-- =============================================================================
-- Guest payment choice at order time, and guest reviews after settlement.
--
-- * A QR order can carry the guest's intent: pay now or at the end, and by
--   cash, card or UPI. Staff still collect and record the payment in POS; this
--   is information only and never marks anything as paid. "Pay now" also raises
--   the table's bill request so a server comes over.
-- * Once a bill for the table is paid, each guest device may leave one review
--   (food, service, comment) into public.feedback, for up to 12 hours after the
--   table is closed. The restaurant can set a Google review link that is offered
--   to every reviewer, whatever their rating.
-- =============================================================================

alter table public.orders
  add column guest_pay_timing text check (guest_pay_timing in ('now', 'later')),
  add column guest_pay_method public.payment_method check (guest_pay_method in ('cash', 'card', 'upi')),
  add constraint orders_guest_pay_pair check ((guest_pay_timing is null) = (guest_pay_method is null));

alter table public.restaurant_settings
  add column google_review_url text
    check (google_review_url is null or (length(google_review_url) <= 500 and google_review_url ~ '^https://[^[:space:]]+$'));

-- -----------------------------------------------------------------------------
-- Guest order entry point, now with the optional payment choice.
-- -----------------------------------------------------------------------------
drop function public.place_guest_order(text, text, jsonb, text);

create function public.place_guest_order(
  p_guest_token_hash text,
  p_idempotency_key text,
  p_items jsonb,
  p_notes text default null,
  p_pay_timing text default null,
  p_pay_method public.payment_method default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_guest public.table_session_guests := app.guest_from_token(p_guest_token_hash);
  v_session public.table_sessions;
  v_result jsonb;
  v_label text;
begin
  if v_guest.status <> 'approved' then
    raise exception 'guest_pending';
  end if;
  if (p_pay_timing is null) <> (p_pay_method is null)
     or (p_pay_timing is not null and p_pay_timing not in ('now', 'later'))
     or (p_pay_method is not null and p_pay_method not in ('cash', 'card', 'upi')) then
    raise exception 'invalid_request' using detail = 'payment';
  end if;

  v_result := app.place_order(v_guest.session_id, v_guest.id, 'qr', p_idempotency_key, p_items, p_notes);
  if p_pay_timing is null or coalesce((v_result ->> 'duplicate')::boolean, false) then
    return v_result;
  end if;

  update public.orders
     set guest_pay_timing = p_pay_timing, guest_pay_method = p_pay_method
   where id = (v_result ->> 'order_id')::uuid;

  -- "Pay now": ask a server to come over, unless the restaurant turned guest bill requests off.
  if p_pay_timing = 'now'
     and coalesce((select allow_customer_bill_request from public.restaurant_settings where restaurant_id = v_guest.restaurant_id), true)
     and not exists (select 1 from public.service_requests
                     where table_session_id = v_guest.session_id and type = 'bill' and status in ('open', 'acknowledged')) then
    select * into v_session from public.table_sessions where id = v_guest.session_id;
    v_label := case p_pay_method when 'upi' then 'UPI' when 'card' then 'card' else 'cash' end;
    insert into public.service_requests (restaurant_id, branch_id, table_id, table_session_id, guest_id, type, note)
    values (v_session.restaurant_id, v_session.branch_id, v_session.table_id, v_session.id, v_guest.id, 'bill',
            'Wants to pay now by ' || v_label || ' (order ' || (v_result ->> 'order_number') || ')');
    perform app.refresh_table_status(v_session.id);
  end if;
  return v_result;
end;
$$;

revoke all on function public.place_guest_order(text, text, jsonb, text, text, public.payment_method) from public, anon, authenticated;
grant execute on function public.place_guest_order(text, text, jsonb, text, text, public.payment_method) to service_role;

-- -----------------------------------------------------------------------------
-- Guest read model: same as before plus bill_paid (any paid bill for the table).
-- -----------------------------------------------------------------------------
create or replace function public.guest_session_state(p_guest_token_hash text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_guest public.table_session_guests := app.guest_from_token(p_guest_token_hash);
begin
  return jsonb_build_object(
    'guest', jsonb_build_object('id', v_guest.id, 'status', v_guest.status),
    'session', (select jsonb_build_object('id', s.id, 'channel', s.realtime_channel, 'status', s.status) from public.table_sessions s where s.id = v_guest.session_id),
    'bill_paid', exists (select 1 from public.invoices i where i.table_session_id = v_guest.session_id and i.status = 'paid' and i.total_minor > 0),
    'orders', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o.id, 'number', o.order_number, 'status', o.status, 'placed_at', o.placed_at,
        'estimated_ready_at', o.estimated_ready_at, 'subtotal_minor', o.subtotal_minor, 'tax_minor', o.tax_minor,
        'service_charge_minor', o.service_charge_minor, 'total_minor', o.total_minor, 'prices_include_tax', o.prices_include_tax,
        'rejection_reason', o.rejection_reason, 'mine', o.guest_id = v_guest.id,
        'pay_timing', o.guest_pay_timing, 'pay_method', o.guest_pay_method,
        'items', (
          select coalesce(jsonb_agg(jsonb_build_object(
            'id', oi.id, 'name', oi.name_snapshot, 'variant', oi.variant_name_snapshot, 'quantity', oi.quantity,
            'line_total_minor', oi.line_total_minor, 'status', oi.status, 'instructions', oi.special_instructions,
            'options', (select coalesce(jsonb_agg(c.name_snapshot order by c.group_name_snapshot), '[]'::jsonb) from public.order_item_customizations c where c.order_item_id = oi.id)
          ) order by oi.created_at), '[]'::jsonb)
          from public.order_items oi where oi.order_id = o.id
        )
      ) order by o.placed_at desc)
      from public.orders o where o.table_session_id = v_guest.session_id
    ), '[]'::jsonb),
    'requests', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'type', r.type, 'status', r.status))
      from public.service_requests r where r.table_session_id = v_guest.session_id and r.status in ('open', 'acknowledged')
    ), '[]'::jsonb)
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- Reviews
-- -----------------------------------------------------------------------------

-- The guest device that may review: it joined the table (approved, or expired
-- when the table closed), the table has a paid bill, and the table is still
-- open or closed less than 12 hours ago. Null when not eligible.
create or replace function app.guest_for_feedback(p_guest_token_hash text)
returns public.table_session_guests
language sql
stable
security definer
set search_path = ''
as $$
  select g.*
  from public.table_session_guests g
  join public.table_sessions s on s.id = g.session_id
  where g.token_hash = p_guest_token_hash
    and g.status in ('approved', 'expired')
    and (s.status in ('active', 'closing') or (s.status = 'closed' and s.closed_at > now() - interval '12 hours'))
    and exists (select 1 from public.invoices i where i.table_session_id = s.id and i.status = 'paid' and i.total_minor > 0)
  limit 1;
$$;

create or replace function public.guest_feedback_state(p_guest_token_hash text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_guest public.table_session_guests := app.guest_for_feedback(p_guest_token_hash);
begin
  if v_guest.id is null then
    return jsonb_build_object('eligible', false);
  end if;
  return jsonb_build_object(
    'eligible', true,
    'submitted', exists (select 1 from public.feedback f where f.table_session_id = v_guest.session_id and f.guest_id = v_guest.id),
    'google_review_url', (select google_review_url from public.restaurant_settings where restaurant_id = v_guest.restaurant_id)
  );
end;
$$;

create or replace function public.submit_guest_feedback(
  p_guest_token_hash text,
  p_food_rating smallint,
  p_service_rating smallint default null,
  p_comment text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_guest public.table_session_guests := app.guest_for_feedback(p_guest_token_hash);
  v_session public.table_sessions;
  v_comment text := nullif(trim(p_comment), '');
begin
  if v_guest.id is null then
    raise exception 'feedback_unavailable';
  end if;
  if p_food_rating is null or p_food_rating not between 1 and 5
     or (p_service_rating is not null and p_service_rating not between 1 and 5)
     or (v_comment is not null and length(v_comment) > 1000) then
    raise exception 'invalid_request' using detail = 'feedback';
  end if;
  select * into v_session from public.table_sessions where id = v_guest.session_id;
  insert into public.feedback (restaurant_id, branch_id, table_session_id, order_id, guest_id, rating, food_rating, service_rating, comment)
  values (
    v_session.restaurant_id, v_session.branch_id, v_session.id,
    (select o.id from public.orders o where o.table_session_id = v_session.id and o.guest_id = v_guest.id order by o.placed_at desc limit 1),
    v_guest.id,
    -- Overall rating: the average of what the guest rated, rounded half up.
    case when p_service_rating is null then p_food_rating else ((p_food_rating + p_service_rating + 1) / 2)::smallint end,
    p_food_rating, p_service_rating, v_comment
  )
  on conflict (table_session_id, guest_id) where guest_id is not null do nothing;
  return jsonb_build_object(
    'google_review_url', (select google_review_url from public.restaurant_settings where restaurant_id = v_session.restaurant_id)
  );
end;
$$;

revoke all on function app.guest_for_feedback(text) from public, anon, authenticated;
revoke all on function public.guest_feedback_state(text) from public, anon, authenticated;
revoke all on function public.submit_guest_feedback(text, smallint, smallint, text) from public, anon, authenticated;
grant execute on function public.guest_feedback_state(text) to service_role;
grant execute on function public.submit_guest_feedback(text, smallint, smallint, text) to service_role;
