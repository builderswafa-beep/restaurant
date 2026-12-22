-- =============================================================================
-- Dinezoq · Cash register accuracy
--  * Cash can only be taken or refunded while a register is open in the branch.
--  * A cash refund is counted in the drawer it was paid out of, even when the
--    sale was on an earlier day.
-- =============================================================================

alter table public.refunds add column cash_session_id uuid;
alter table public.refunds
  add constraint refunds_cash_session_fkey
  foreign key (cash_session_id, restaurant_id) references public.cash_register_sessions (id, restaurant_id);
create index refunds_cash_session_idx on public.refunds (cash_session_id) where cash_session_id is not null;

-- Earlier refunds were counted in the register that took the payment.
update public.refunds r
   set cash_session_id = p.cash_session_id
  from public.payments p
 where p.id = r.payment_id and p.method = 'cash' and p.cash_session_id is not null;

create or replace function public.close_cash_register(
  p_session_id uuid,
  p_counted_cash_minor bigint,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cs public.cash_register_sessions;
  v_cash_in bigint := 0;
  v_cash_out bigint := 0;
  v_expected bigint := 0;
  v_variance bigint := 0;
begin
  select * into v_cs from public.cash_register_sessions where id = p_session_id for update;
  if v_cs.id is null or not app.has_permission(v_cs.restaurant_id, 'cash.manage', v_cs.branch_id) then
    raise exception 'forbidden';
  end if;
  if v_cs.status <> 'open' then
    raise exception 'invalid_transition';
  end if;
  if p_counted_cash_minor < 0 then
    raise exception 'invalid_request';
  end if;

  select coalesce(sum(amount_minor), 0)
    into v_cash_in
  from public.payments
  where cash_session_id = p_session_id
    and method = 'cash'
    and status in ('succeeded', 'partially_refunded', 'refunded');

  select coalesce(sum(r.amount_minor), 0)
    into v_cash_out
  from public.refunds r
  join public.payments p on p.id = r.payment_id
  where r.cash_session_id = p_session_id
    and p.method = 'cash'
    and r.status = 'succeeded';

  v_expected := v_cs.opening_float_minor + v_cash_in - v_cash_out;
  v_variance := p_counted_cash_minor - v_expected;

  update public.cash_register_sessions
     set status = 'closed',
         closed_by = auth.uid(),
         closed_at = now(),
         expected_cash_minor = v_expected,
         counted_cash_minor = p_counted_cash_minor,
         variance_minor = v_variance,
         notes = coalesce(nullif(trim(p_notes), ''), notes)
   where id = p_session_id;

  return jsonb_build_object(
    'expected_cash_minor', v_expected,
    'counted_cash_minor', p_counted_cash_minor,
    'variance_minor', v_variance
  );
end;
$$;

create or replace function public.record_manual_payment(
  p_invoice_id uuid,
  p_method public.payment_method,
  p_amount_minor bigint,
  p_tip_minor bigint default 0,
  p_reference text default null,
  p_cash_session_id uuid default null,
  p_idempotency_key text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inv public.invoices;
  v_existing uuid;
  v_idem text := coalesce(nullif(trim(p_idempotency_key), ''), replace(gen_random_uuid()::text, '-', ''));
  v_cash_id uuid := p_cash_session_id;
  v_payment_id uuid;
  v_new_paid bigint;
  v_new_status public.invoice_status;
begin
  select * into v_inv from public.invoices where id = p_invoice_id for update;
  if v_inv.id is null or not app.has_permission(v_inv.restaurant_id, 'billing.manage', v_inv.branch_id) then
    raise exception 'forbidden';
  end if;
  if p_method not in ('cash', 'card', 'upi', 'other') then
    raise exception 'invalid_request';
  end if;
  if length(v_idem) < 8 or length(v_idem) > 100 then
    raise exception 'invalid_request';
  end if;

  select id into v_existing from public.payments where restaurant_id = v_inv.restaurant_id and idempotency_key = v_idem;
  if v_existing is not null then
    return v_existing;
  end if;

  if v_inv.status not in ('issued', 'partially_paid') then
    raise exception 'invalid_transition';
  end if;
  if p_amount_minor is null or p_amount_minor <= 0 or coalesce(p_tip_minor, 0) < 0 then
    raise exception 'invalid_request';
  end if;
  if v_inv.paid_minor + p_amount_minor > v_inv.total_minor then
    raise exception 'overpayment';
  end if;

  if p_method = 'cash' then
    -- Lock the register so it can't be closed (and counted) while this payment is saved.
    if v_cash_id is not null then
      perform 1 from public.cash_register_sessions
       where id = v_cash_id and branch_id = v_inv.branch_id and status = 'open'
         for share;
      if not found then
        raise exception 'cash_register_closed';
      end if;
    else
      select id into v_cash_id
      from public.cash_register_sessions
      where branch_id = v_inv.branch_id and status = 'open'
      order by opened_at desc
      limit 1
      for share;
      if v_cash_id is null then
        raise exception 'cash_register_required';
      end if;
    end if;
  else
    v_cash_id := null;
  end if;

  insert into public.payments (
    restaurant_id, branch_id, invoice_id, method, provider, status,
    amount_minor, tip_minor, currency, idempotency_key,
    reference, cash_session_id, received_by, succeeded_at
  )
  values (
    v_inv.restaurant_id, v_inv.branch_id, v_inv.id, p_method, 'manual', 'succeeded',
    p_amount_minor, coalesce(p_tip_minor, 0), v_inv.currency, v_idem,
    nullif(trim(p_reference), ''), v_cash_id, auth.uid(), now()
  )
  returning id into v_payment_id;

  v_new_paid := v_inv.paid_minor + p_amount_minor;
  v_new_status := case when v_new_paid >= v_inv.total_minor then 'paid'::public.invoice_status else 'partially_paid'::public.invoice_status end;

  update public.invoices
     set paid_minor = v_new_paid,
         status = v_new_status
   where id = v_inv.id;

  if v_inv.table_session_id is not null then
    perform app.refresh_table_status(v_inv.table_session_id);
    perform app.broadcast_session_event(v_inv.table_session_id, 'bill_updated', jsonb_build_object('invoice_id', v_inv.id, 'status', v_new_status::text));
  end if;

  return v_payment_id;
end;
$$;

create or replace function public.record_refund(
  p_payment_id uuid,
  p_amount_minor bigint,
  p_reason text,
  p_idempotency_key text default null,
  p_provider_refund_id text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pay public.payments;
  v_inv public.invoices;
  v_already_refunded bigint := 0;
  v_idem text := coalesce(nullif(trim(p_idempotency_key), ''), replace(gen_random_uuid()::text, '-', ''));
  v_existing uuid;
  v_refund_id uuid;
  v_new_pay_refunded bigint;
  v_new_inv_refunded bigint;
  v_cash_id uuid;
begin
  select * into v_pay from public.payments where id = p_payment_id for update;
  if v_pay.id is null or not app.has_permission(v_pay.restaurant_id, 'billing.refund', v_pay.branch_id) then
    raise exception 'forbidden';
  end if;
  if nullif(trim(p_reason), '') is null or length(trim(p_reason)) > 200 then
    raise exception 'reason_required';
  end if;

  select id into v_existing from public.refunds where restaurant_id = v_pay.restaurant_id and idempotency_key = v_idem;
  if v_existing is not null then
    return v_existing;
  end if;

  if v_pay.status not in ('succeeded', 'partially_refunded') then
    raise exception 'invalid_transition';
  end if;

  select coalesce(sum(amount_minor), 0) into v_already_refunded
  from public.refunds
  where payment_id = p_payment_id and status = 'succeeded';

  if p_amount_minor is null or p_amount_minor <= 0 or v_already_refunded + p_amount_minor > v_pay.amount_minor then
    raise exception 'invalid_request';
  end if;

  -- Cash goes back out of a drawer that is open now: the one that took the payment
  -- if it is still open, otherwise the branch's latest open one.
  if v_pay.method = 'cash' then
    select id into v_cash_id
    from public.cash_register_sessions
    where branch_id = v_pay.branch_id and status = 'open'
    order by (id is not distinct from v_pay.cash_session_id) desc, opened_at desc
    limit 1
    for share;
    if v_cash_id is null then
      raise exception 'cash_register_required';
    end if;
  end if;

  select * into v_inv from public.invoices where id = v_pay.invoice_id for update;

  insert into public.refunds (
    restaurant_id, payment_id, amount_minor, status, reason,
    idempotency_key, provider_refund_id, approved_by, created_by, cash_session_id
  )
  values (
    v_pay.restaurant_id, v_pay.id, p_amount_minor, 'succeeded', trim(p_reason),
    v_idem, p_provider_refund_id, auth.uid(), auth.uid(), v_cash_id
  )
  returning id into v_refund_id;

  v_new_pay_refunded := v_already_refunded + p_amount_minor;
  update public.payments
     set status = case when v_new_pay_refunded >= amount_minor then 'refunded'::public.payment_status else 'partially_refunded'::public.payment_status end
   where id = v_pay.id;

  v_new_inv_refunded := v_inv.refunded_minor + p_amount_minor;
  update public.invoices
     set refunded_minor = v_new_inv_refunded,
         status = case when v_new_inv_refunded >= v_inv.paid_minor and v_inv.paid_minor > 0 then 'refunded'::public.invoice_status else v_inv.status end
   where id = v_inv.id;

  return v_refund_id;
end;
$$;
