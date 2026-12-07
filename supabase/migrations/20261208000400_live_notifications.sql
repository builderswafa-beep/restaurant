-- Live staff notifications.
-- Until now nothing wrote to public.notifications, so the dashboard bell was always
-- empty. These triggers record the events staff need to react to. Each row is
-- addressed to a permission; RLS (notifications_select) shows it only to staff who
-- hold that permission in that branch, and Realtime delivers it to their dashboard.
--
--   new order              -> orders.view      (kitchen, waiters, cashier, managers)
--   order ready to serve   -> service.handle   (waiters, managers)
--   waiter / bill request  -> service.handle
--   guest waiting to join  -> tables.sessions  (waiters, cashier, managers)
--   online payment         -> billing.view
--   stock at reorder level -> inventory.view
--
-- data.actor_id is the signed-in user who caused the event (null for guests and
-- payment webhooks) so the app does not pop up an alert for your own action.

create or replace function app.notify(
  p_restaurant uuid,
  p_branch uuid,
  p_permission text,
  p_type text,
  p_title text,
  p_body text,
  p_entity_type text,
  p_entity_id uuid,
  p_data jsonb default '{}'::jsonb
) returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications
    (restaurant_id, branch_id, audience_permission, type, title, body, entity_type, entity_id, data)
  values
    (p_restaurant, p_branch, p_permission, p_type, p_title, p_body, p_entity_type, p_entity_id,
     coalesce(p_data, '{}'::jsonb) || jsonb_build_object('actor_id', auth.uid()));
$$;
revoke all on function app.notify(uuid, uuid, text, text, text, text, text, uuid, jsonb) from public, anon, authenticated;

create or replace function app.table_label(p_table uuid) returns text
language sql stable security definer set search_path = ''
as $$
  -- "T4" -> "Table T4"; "table 2" -> "Table 2" (staff often name tables "Table 2").
  select 'Table ' || regexp_replace(btrim(label), '^table\s*', '', 'i')
  from public.restaurant_tables where id = p_table
$$;
revoke all on function app.table_label(uuid) from public, anon, authenticated;

create or replace function app.money_label(p_minor bigint, p_currency text) returns text
language sql immutable set search_path = ''
as $$ select upper(coalesce(p_currency, '')) || ' ' || to_char(coalesce(p_minor, 0) / 100.0, 'FM999999990.00') $$;

-- Orders: new and ready to serve ------------------------------------------------
create or replace function app.orders_notify() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_where text := coalesce(app.table_label(new.table_id), initcap(replace(new.order_type::text, '_', ' ')));
begin
  if tg_op = 'INSERT' then
    perform app.notify(
      new.restaurant_id, new.branch_id, 'orders.view', 'order.new',
      'New order #' || new.order_number || ' · ' || v_where,
      case new.source when 'qr' then 'Placed by the guest from the QR menu.'
                      when 'waiter' then 'Placed by a waiter.'
                      else 'Placed at the counter.' end,
      'order', new.id,
      jsonb_build_object('order_number', new.order_number, 'table_id', new.table_id, 'source', new.source));
  elsif new.status = 'ready' and old.status is distinct from 'ready' then
    perform app.notify(
      new.restaurant_id, new.branch_id, 'service.handle', 'order.ready',
      'Order #' || new.order_number || ' is ready · ' || v_where,
      'Pick it up from the kitchen and serve it.',
      'order', new.id,
      jsonb_build_object('order_number', new.order_number, 'table_id', new.table_id));
  end if;
  return null;
end;
$$;
drop trigger if exists orders_notify on public.orders;
create trigger orders_notify after insert or update of status on public.orders
  for each row execute function app.orders_notify();

-- Service requests (call waiter, water, bill, ...) -------------------------------
create or replace function app.service_requests_notify() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform app.notify(
    new.restaurant_id, new.branch_id, 'service.handle', 'service.' || new.type::text,
    coalesce(app.table_label(new.table_id), 'A table') || ': ' ||
      case new.type when 'waiter' then 'calling a waiter'
                    when 'water' then 'asking for water'
                    when 'cutlery' then 'asking for cutlery'
                    when 'bill' then 'asking for the bill'
                    else 'needs help' end,
    nullif(btrim(coalesce(new.note, '')), ''),
    'service_request', new.id,
    jsonb_build_object('table_id', new.table_id, 'request_type', new.type));
  return null;
end;
$$;
drop trigger if exists service_requests_notify on public.service_requests;
create trigger service_requests_notify after insert on public.service_requests
  for each row execute function app.service_requests_notify();

-- Guests waiting for approval to join a table -------------------------------------
create or replace function app.session_guests_notify() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_table uuid;
begin
  if new.status <> 'pending' then
    return null;
  end if;
  select table_id into v_table from public.table_sessions where id = new.session_id;
  perform app.notify(
    new.restaurant_id, new.branch_id, 'tables.sessions', 'guest.pending',
    'Guest waiting to join ' || coalesce(app.table_label(v_table), 'a table'),
    'Approve or decline them on the table screen.',
    'table_session_guest', new.id,
    jsonb_build_object('table_id', v_table, 'session_id', new.session_id));
  return null;
end;
$$;
drop trigger if exists session_guests_notify on public.table_session_guests;
create trigger session_guests_notify after insert on public.table_session_guests
  for each row execute function app.session_guests_notify();

-- Online payments that succeed (card / UPI via Razorpay or Stripe) ----------------
create or replace function app.payments_notify() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_invoice text;
begin
  if new.provider is null or new.status <> 'succeeded'
     or (tg_op = 'UPDATE' and old.status = 'succeeded') then
    return null;
  end if;
  select invoice_number into v_invoice from public.invoices where id = new.invoice_id;
  perform app.notify(
    new.restaurant_id, new.branch_id, 'billing.view', 'payment.received',
    'Online payment received · ' || app.money_label(new.amount_minor + coalesce(new.tip_minor, 0), new.currency),
    coalesce('Invoice ' || v_invoice, 'Invoice') || ' via ' || initcap(new.provider::text) || '.',
    'invoice', new.invoice_id,
    jsonb_build_object('payment_id', new.id, 'amount_minor', new.amount_minor));
  return null;
end;
$$;
drop trigger if exists payments_notify on public.payments;
create trigger payments_notify after insert or update of status on public.payments
  for each row execute function app.payments_notify();

-- Low stock: fires once when stock falls to or below the reorder level ------------
create or replace function app.inventory_levels_notify() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_name text;
  v_reorder numeric;
  v_unit text;
begin
  select name, reorder_level, base_unit::text into v_name, v_reorder, v_unit
    from public.ingredients where id = new.ingredient_id;
  if v_reorder is null or v_reorder <= 0 or new.quantity > v_reorder
     or (tg_op = 'UPDATE' and old.quantity <= v_reorder) then
    return null;
  end if;
  perform app.notify(
    new.restaurant_id, new.branch_id, 'inventory.view', 'stock.low',
    'Low stock: ' || v_name,
    'Only ' || trim(to_char(new.quantity, 'FM999999990.###')) || ' ' || coalesce(v_unit, '') ||
      ' left (reorder level ' || trim(to_char(v_reorder, 'FM999999990.###')) || ').',
    'ingredient', new.ingredient_id,
    jsonb_build_object('quantity', new.quantity, 'reorder_level', v_reorder));
  return null;
end;
$$;
drop trigger if exists inventory_levels_notify on public.inventory_levels;
create trigger inventory_levels_notify after insert or update of quantity on public.inventory_levels
  for each row execute function app.inventory_levels_notify();

-- Marking notifications read: users insert their own read receipts (policy
-- notification_reads_insert). Make re-marking harmless.
create unique index if not exists notification_reads_unique on public.notification_reads (notification_id, user_id);
