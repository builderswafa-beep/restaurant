-- =============================================================================
-- DineOS · Phase 7 hardening: storage quotas, billing edge cases, hot indexes
-- =============================================================================

-- 1. Per-plan storage quotas (max_storage_mb), measured from storage.objects.
--    food_media.file_size_bytes is kept for display.
alter table public.food_media
  add column if not exists file_size_bytes bigint not null default 0 check (file_size_bytes >= 0);

create or replace function public.check_restaurant_storage_quota(
  p_restaurant_id uuid,
  p_additional_bytes bigint default 0
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_used_bytes bigint;
  v_limit_mb integer;
  v_limit_bytes bigint;
begin
  if not (app.is_member(p_restaurant_id) or app.is_platform_admin()) then
    raise exception 'forbidden';
  end if;

  if p_additional_bytes is null or p_additional_bytes < 0 then
    raise exception 'invalid_request';
  end if;

  -- Real usage: every stored object under this restaurant's folder, whatever the
  -- browser reported, including files not (yet) attached to a row.
  select coalesce(sum(coalesce((o.metadata->>'size')::bigint, 0)), 0)
    into v_used_bytes
  from storage.objects o
  where o.bucket_id in ('menu-media', 'food-3d', 'branding')
    and o.name like p_restaurant_id::text || '/%';

  select p.max_storage_mb into v_limit_mb
  from public.restaurant_subscriptions s
  join public.subscription_plans p on p.id = s.plan_id
  where s.restaurant_id = p_restaurant_id
    and s.status in ('trialing', 'active', 'past_due')
  order by s.created_at desc
  limit 1;

  v_limit_mb := coalesce(v_limit_mb, 2048);
  v_limit_bytes := v_limit_mb::bigint * 1024 * 1024;

  return jsonb_build_object(
    'allowed', (v_used_bytes + p_additional_bytes) <= v_limit_bytes,
    'used_bytes', v_used_bytes,
    'limit_bytes', v_limit_bytes
  );
end;
$$;

revoke all on function public.check_restaurant_storage_quota(uuid, bigint) from public, anon;
grant execute on function public.check_restaurant_storage_quota(uuid, bigint) to authenticated, service_role;

-- 2. Prevent concurrent online payment intents from exceeding the unpaid balance.
create or replace function public.create_online_payment_intent(
  p_invoice_id uuid,
  p_provider public.payment_provider,
  p_amount_minor bigint,
  p_provider_order_id text,
  p_idempotency_key text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inv public.invoices;
  v_existing uuid;
  v_pending_minor bigint;
  v_payment_id uuid;
begin
  select * into v_inv from public.invoices where id = p_invoice_id for update;
  if v_inv.id is null then
    raise exception 'invalid_request';
  end if;
  if p_provider not in ('razorpay', 'stripe') then
    raise exception 'invalid_request';
  end if;
  if v_inv.status not in ('issued', 'partially_paid') then
    raise exception 'invalid_transition';
  end if;

  select id into v_existing from public.payments
  where restaurant_id = v_inv.restaurant_id and idempotency_key = p_idempotency_key;
  if v_existing is not null then
    return v_existing;
  end if;

  select coalesce(sum(amount_minor), 0) into v_pending_minor
  from public.payments
  where invoice_id = p_invoice_id and status = 'pending'
    and created_at > now() - interval '30 minutes';

  if p_amount_minor <= 0 or v_inv.paid_minor + v_pending_minor + p_amount_minor > v_inv.total_minor then
    if v_pending_minor > 0 then
      raise exception 'pending_payment_exists';
    end if;
    raise exception 'invalid_request';
  end if;

  insert into public.payments (
    restaurant_id, branch_id, invoice_id, method, provider, status,
    amount_minor, currency, idempotency_key, provider_order_id
  )
  values (
    v_inv.restaurant_id, v_inv.branch_id, v_inv.id, 'online', p_provider, 'pending',
    p_amount_minor, v_inv.currency, p_idempotency_key, p_provider_order_id
  )
  returning id into v_payment_id;

  return v_payment_id;
end;
$$;

-- 3. Handle verified webhook payments for voided invoices and overpayments safely:
--    record the captured payment for refund/reconciliation without marking a
--    void invoice as paid or pushing paid_minor above total_minor.
create or replace function public.apply_verified_webhook_payment(
  p_provider public.payment_provider,
  p_event_id text,
  p_event_type text,
  p_payload jsonb,
  p_signature_valid boolean,
  p_provider_order_id text,
  p_provider_payment_id text,
  p_amount_minor bigint,
  p_status public.payment_status,
  p_failure_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event_row_id uuid;
  v_pay public.payments;
  v_inv public.invoices;
  v_new_paid bigint;
  v_new_status public.invoice_status;
begin
  insert into public.payment_webhook_events (
    provider, event_id, event_type, payload, signature_valid
  )
  values (
    p_provider, p_event_id, p_event_type, p_payload, p_signature_valid
  )
  on conflict (provider, event_id) do nothing
  returning id into v_event_row_id;

  if v_event_row_id is null then
    return jsonb_build_object('ok', true, 'duplicate', true);
  end if;

  if not p_signature_valid then
    update public.payment_webhook_events
       set error = 'invalid_signature', processed_at = now()
     where id = v_event_row_id;
    return jsonb_build_object('ok', false, 'error', 'invalid_signature');
  end if;

  select * into v_pay
  from public.payments
  where provider = p_provider
    and (
      (p_provider_order_id is not null and provider_order_id = p_provider_order_id)
      or (p_provider_payment_id is not null and provider_payment_id = p_provider_payment_id)
    )
  for update;

  if v_pay.id is null then
    update public.payment_webhook_events
       set error = 'payment_not_found', processed_at = now()
     where id = v_event_row_id;
    return jsonb_build_object('ok', false, 'error', 'payment_not_found');
  end if;

  if v_pay.status = 'succeeded' then
    update public.payment_webhook_events set processed_at = now() where id = v_event_row_id;
    return jsonb_build_object('ok', true, 'already_succeeded', true, 'payment_id', v_pay.id);
  end if;

  if p_status = 'succeeded' then
    if p_amount_minor is not null and p_amount_minor <> v_pay.amount_minor then
      update public.payment_webhook_events
         set error = 'amount_mismatch', processed_at = now()
       where id = v_event_row_id;
      return jsonb_build_object('ok', false, 'error', 'amount_mismatch');
    end if;

    select * into v_inv from public.invoices where id = v_pay.invoice_id for update;

    if v_inv.status = 'void' then
      update public.payments
         set status = 'succeeded',
             provider_payment_id = coalesce(p_provider_payment_id, provider_payment_id),
             succeeded_at = now(),
             failure_reason = 'void_invoice_needs_refund'
       where id = v_pay.id;

      update public.payment_webhook_events
         set error = 'void_invoice_payment', processed_at = now()
       where id = v_event_row_id;

      return jsonb_build_object('ok', true, 'warning', 'void_invoice_payment', 'payment_id', v_pay.id);
    end if;

    if v_inv.paid_minor + v_pay.amount_minor > v_inv.total_minor then
      update public.payments
         set status = 'succeeded',
             provider_payment_id = coalesce(p_provider_payment_id, provider_payment_id),
             succeeded_at = now(),
             failure_reason = 'overpayment_needs_refund'
       where id = v_pay.id;

      if v_inv.paid_minor < v_inv.total_minor then
        update public.invoices
           set paid_minor = v_inv.total_minor,
               status = 'paid'::public.invoice_status
         where id = v_inv.id;
        if v_inv.table_session_id is not null then
          perform app.refresh_table_status(v_inv.table_session_id);
          perform app.broadcast_session_event(v_inv.table_session_id, 'bill_updated', jsonb_build_object('invoice_id', v_inv.id, 'status', 'paid'));
        end if;
      end if;

      update public.payment_webhook_events
         set error = 'overpayment', processed_at = now()
       where id = v_event_row_id;

      return jsonb_build_object('ok', true, 'warning', 'overpayment', 'payment_id', v_pay.id);
    end if;

    update public.payments
       set status = 'succeeded',
           provider_payment_id = coalesce(p_provider_payment_id, provider_payment_id),
           succeeded_at = now()
     where id = v_pay.id;

    v_new_paid := v_inv.paid_minor + v_pay.amount_minor;
    v_new_status := case when v_new_paid >= v_inv.total_minor then 'paid'::public.invoice_status else 'partially_paid'::public.invoice_status end;

    update public.invoices
       set paid_minor = v_new_paid,
           status = v_new_status
     where id = v_inv.id;

    if v_inv.table_session_id is not null then
      perform app.refresh_table_status(v_inv.table_session_id);
      perform app.broadcast_session_event(v_inv.table_session_id, 'bill_updated', jsonb_build_object('invoice_id', v_inv.id, 'status', v_new_status::text));
    end if;
  elsif p_status in ('failed', 'cancelled') then
    update public.payments
       set status = p_status,
           provider_payment_id = coalesce(p_provider_payment_id, provider_payment_id),
           failure_reason = p_failure_reason
     where id = v_pay.id;
  end if;

  update public.payment_webhook_events set processed_at = now() where id = v_event_row_id;
  return jsonb_build_object('ok', true, 'payment_id', v_pay.id, 'invoice_id', v_pay.invoice_id);
end;
$$;

-- 4. Hot-query indexes for live orders, billing, payments, and platform audit logs.
create index if not exists orders_branch_date_status_idx
  on public.orders (branch_id, business_date, status);
create index if not exists invoices_branch_status_idx
  on public.invoices (branch_id, status);
create index if not exists payments_branch_status_idx
  on public.payments (branch_id, status, succeeded_at desc);
create index if not exists audit_logs_created_idx
  on public.audit_logs (created_at desc);
