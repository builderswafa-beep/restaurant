-- =============================================================================
-- DineOS · 0013 · Ordering: table sessions, place_order, kitchen and service flow
--
-- Every write to orders, order_items, kitchen_tickets, table_sessions,
-- table_session_guests and service_requests goes through these functions
-- (RLS gives authenticated users read access only). Guest functions are
-- executable by service_role only: the Next.js route handlers call them after
-- reading the guest's httpOnly cookie and hashing it.
--
-- Errors are raised with a stable machine-readable message (e.g. 'item_unavailable')
-- and optional DETAIL; the app maps them to user-facing text.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Money helpers (mirror src/lib/money.ts exactly)
-- -----------------------------------------------------------------------------
create or replace function app.apply_bps(p_amount bigint, p_bps integer)
returns bigint
language sql
immutable
set search_path = ''
as $$
  select (sign(p_amount * p_bps) * floor((abs(p_amount * p_bps) + 5000) / 10000.0))::bigint;
$$;

-- Tax contained in a tax-inclusive amount: gross - round(gross * 10000 / (10000 + bps)).
create or replace function app.inclusive_tax(p_gross bigint, p_bps integer)
returns bigint
language sql
immutable
set search_path = ''
as $$
  select p_gross - floor((p_gross * 10000 + floor((10000 + p_bps) / 2)) / (10000 + p_bps)::numeric)::bigint;
$$;

create or replace function app.branch_business_date(p_branch uuid)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select (now() at time zone coalesce(b.timezone, r.timezone))::date
  from public.branches b join public.restaurants r on r.id = b.restaurant_id
  where b.id = p_branch;
$$;

-- -----------------------------------------------------------------------------
-- Table status: derived from the session's orders and open requests.
-- Priority: food_ready > bill_requested > ordering > preparing > served > occupied.
-- -----------------------------------------------------------------------------
create or replace function app.refresh_table_status(p_session uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_session public.table_sessions;
  v_status public.table_status;
begin
  select * into v_session from public.table_sessions where id = p_session;
  if v_session.id is null then
    return;
  end if;
  if v_session.status not in ('active', 'closing') then
    v_status := 'available';
  else
    select case
      when bool_or(o.status = 'ready' or o.status = 'partially_ready') then 'food_ready'
      when exists (select 1 from public.service_requests s where s.table_session_id = p_session and s.type = 'bill' and s.status in ('open', 'acknowledged')) then 'bill_requested'
      when bool_or(o.status = 'placed') then 'ordering'
      when bool_or(o.status in ('accepted', 'preparing')) then 'preparing'
      when bool_or(o.status = 'served') then 'served'
      else 'occupied'
    end::public.table_status
    into v_status
    from public.orders o
    where o.table_session_id = p_session and o.status not in ('rejected', 'cancelled');
    -- No orders at all: bool_or over zero rows is null → falls through to the bill check / occupied.
    if v_status is null then
      v_status := case when exists (select 1 from public.service_requests s where s.table_session_id = p_session and s.type = 'bill' and s.status in ('open', 'acknowledged'))
                       then 'bill_requested' else 'occupied' end;
    end if;
  end if;
  update public.restaurant_tables
     set status = v_status, status_changed_at = now()
   where id = v_session.table_id and status is distinct from v_status and status <> 'disabled';
end;
$$;

-- -----------------------------------------------------------------------------
-- Sessions
-- -----------------------------------------------------------------------------

-- Staff opens (or returns the already-open) session for a table.
create or replace function public.open_table_session(p_table uuid, p_party_size integer default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_table public.restaurant_tables;
  v_settings public.restaurant_settings;
  v_session public.table_sessions;
begin
  select * into v_table from public.restaurant_tables where id = p_table;
  if v_table.id is null or not app.has_permission(v_table.restaurant_id, 'tables.sessions', v_table.branch_id) then
    raise exception 'forbidden';
  end if;
  if not v_table.is_enabled then
    raise exception 'table_disabled';
  end if;
  if p_party_size is not null and (p_party_size < 1 or p_party_size > 100) then
    raise exception 'invalid_party_size';
  end if;
  select * into v_session from public.table_sessions where table_id = p_table and status in ('active', 'closing') for update;
  if v_session.id is null then
    select * into v_settings from public.restaurant_settings where restaurant_id = v_table.restaurant_id;
    insert into public.table_sessions (restaurant_id, branch_id, table_id, opened_via, opened_by, party_size, waiter_id, join_pin, join_pin_rotated_at)
    values (
      v_table.restaurant_id, v_table.branch_id, v_table.id, 'waiter', auth.uid(), p_party_size, auth.uid(),
      case when coalesce(v_settings.require_table_pin, false) then lpad((floor(random() * 10000))::int::text, 4, '0') end,
      case when coalesce(v_settings.require_table_pin, false) then now() end
    )
    returning * into v_session;
    perform app.refresh_table_status(v_session.id);
  end if;
  return jsonb_build_object('session_id', v_session.id, 'join_pin', v_session.join_pin);
end;
$$;

-- Guest scans the table QR. Opens a session (unless a PIN is required, in which
-- case staff must have opened it) and registers the device.
create or replace function public.open_guest_session(
  p_qr_token text,
  p_guest_token_hash text,
  p_pin text default null,
  p_user_agent text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_qr public.table_qr_tokens;
  v_table public.restaurant_tables;
  v_settings public.restaurant_settings;
  v_session public.table_sessions;
  v_guest public.table_session_guests;
begin
  if p_guest_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'guest_invalid';
  end if;
  select * into v_qr from public.table_qr_tokens where token = p_qr_token and is_active and revoked_at is null;
  if v_qr.id is null then
    raise exception 'qr_invalid';
  end if;
  select * into v_table from public.restaurant_tables where id = v_qr.table_id;
  if not v_table.is_enabled or v_table.merged_into_table_id is not null
     or not exists (select 1 from public.branches b where b.id = v_table.branch_id and b.is_active)
     or not exists (select 1 from public.restaurants r where r.id = v_table.restaurant_id and r.status in ('trial', 'active')) then
    raise exception 'table_unavailable';
  end if;
  select * into v_settings from public.restaurant_settings where restaurant_id = v_table.restaurant_id;

  -- Returning device: same token, same table, session still open.
  select g.* into v_guest
  from public.table_session_guests g
  join public.table_sessions s on s.id = g.session_id
  where g.token_hash = p_guest_token_hash and s.table_id = v_table.id and s.status = 'active'
    and g.status in ('pending', 'approved') and g.expires_at > now();
  if v_guest.id is not null then
    update public.table_session_guests
       set last_seen_at = now(), expires_at = now() + make_interval(mins => coalesce(v_settings.guest_session_ttl_minutes, 240))
     where id = v_guest.id;
    select * into v_session from public.table_sessions where id = v_guest.session_id;
    return jsonb_build_object('session_id', v_session.id, 'guest_id', v_guest.id, 'guest_status', v_guest.status, 'channel', v_session.realtime_channel);
  end if;
  if exists (select 1 from public.table_session_guests where token_hash = p_guest_token_hash) then
    -- Token belongs to another (or an ended) session: the caller must issue a fresh token.
    raise exception 'guest_token_in_use';
  end if;

  select * into v_session from public.table_sessions where table_id = v_table.id and status in ('active', 'closing') for update;
  if v_session.id is null then
    if coalesce(v_settings.require_table_pin, false) then
      raise exception 'session_not_open';
    end if;
    begin
      insert into public.table_sessions (restaurant_id, branch_id, table_id, opened_via)
      values (v_table.restaurant_id, v_table.branch_id, v_table.id, 'qr')
      returning * into v_session;
    exception when unique_violation then
      -- Two diners scanned at the same moment: join the session the other one opened.
      select * into v_session from public.table_sessions where table_id = v_table.id and status in ('active', 'closing');
    end;
    perform app.refresh_table_status(v_session.id);
  elsif v_session.status <> 'active' then
    raise exception 'session_closing';
  elsif coalesce(v_settings.require_table_pin, false) and v_session.join_pin is not null
        and (p_pin is null or p_pin <> v_session.join_pin) then
    raise exception 'invalid_pin';
  end if;

  insert into public.table_session_guests (restaurant_id, branch_id, session_id, token_hash, status, user_agent, expires_at)
  values (
    v_table.restaurant_id, v_table.branch_id, v_session.id, p_guest_token_hash,
    (case when coalesce(v_settings.require_waiter_approval, false) then 'pending' else 'approved' end)::public.guest_status,
    left(p_user_agent, 300),
    now() + make_interval(mins => coalesce(v_settings.guest_session_ttl_minutes, 240))
  )
  returning * into v_guest;
  update public.table_sessions set last_activity_at = now() where id = v_session.id;
  return jsonb_build_object('session_id', v_session.id, 'guest_id', v_guest.id, 'guest_status', v_guest.status, 'channel', v_session.realtime_channel);
end;
$$;

-- Resolves a guest cookie to its (approved or pending) guest row in an active session.
create or replace function app.guest_from_token(p_guest_token_hash text)
returns public.table_session_guests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_guest public.table_session_guests;
begin
  select g.* into v_guest
  from public.table_session_guests g
  join public.table_sessions s on s.id = g.session_id
  where g.token_hash = p_guest_token_hash and g.expires_at > now() and s.status = 'active'
    and g.status in ('pending', 'approved');
  if v_guest.id is null then
    raise exception 'guest_invalid';
  end if;
  update public.table_session_guests set last_seen_at = now() where id = v_guest.id;
  return v_guest;
end;
$$;

-- -----------------------------------------------------------------------------
-- Stock deduction (per restaurant_settings.stock_deduction_policy)
-- -----------------------------------------------------------------------------
create or replace function app.deduct_stock(p_order uuid, p_statuses public.order_item_status[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item record;
begin
  for v_item in
    select oi.id, oi.restaurant_id, oi.branch_id, oi.menu_item_id, oi.variant_id, oi.quantity
    from public.order_items oi
    where oi.order_id = p_order and oi.stock_deducted_at is null and oi.status = any (p_statuses)
    for update
  loop
    insert into public.stock_movements (restaurant_id, branch_id, ingredient_id, movement_type, quantity, reference_type, reference_id, dedupe_key, created_by)
    select v_item.restaurant_id, v_item.branch_id, ri.ingredient_id, 'sale_consumption',
           -(ri.quantity * (10000 + ri.waste_bps) / 10000.0 * v_item.quantity),
           'order_item', v_item.id, 'sale:' || v_item.id || ':' || ri.ingredient_id, auth.uid()
    from public.recipe_ingredients ri
    where ri.recipe_id = (
      -- Variant-specific recipe first, then the item-level recipe.
      select r.id from public.recipes r
      where r.menu_item_id = v_item.menu_item_id and (r.variant_id = v_item.variant_id or r.variant_id is null)
      order by (r.variant_id is null) limit 1
    )
    on conflict (dedupe_key) do nothing;
    update public.order_items set stock_deducted_at = now() where id = v_item.id;
  end loop;
end;
$$;

create or replace function app.reverse_stock(p_order_item uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.stock_movements (restaurant_id, branch_id, ingredient_id, movement_type, quantity, reference_type, reference_id, dedupe_key, reason, created_by)
  select m.restaurant_id, m.branch_id, m.ingredient_id, 'sale_reversal', -m.quantity, 'order_item', p_order_item,
         'reversal:' || p_order_item || ':' || m.ingredient_id, 'Order item cancelled', auth.uid()
  from public.stock_movements m
  where m.reference_type = 'order_item' and m.reference_id = p_order_item and m.movement_type = 'sale_consumption'
  on conflict (dedupe_key) do nothing;
  update public.order_items set stock_deducted_at = null where id = p_order_item;
end;
$$;

-- -----------------------------------------------------------------------------
-- Order status is derived from item statuses (kitchen progress), then history,
-- stock deduction and table status follow.
-- -----------------------------------------------------------------------------
create or replace function app.recompute_order_status(p_order uuid, p_actor_type public.actor_type default 'staff')
returns public.order_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
  v_new public.order_status;
  v_policy public.stock_deduction_policy;
begin
  select * into v_order from public.orders where id = p_order for update;
  if v_order.status in ('completed', 'rejected', 'cancelled') then
    return v_order.status;
  end if;
  select case
    when count(*) = 0 then null
    when bool_and(status = 'served') then 'served'
    when bool_and(status in ('ready', 'served')) then 'ready'
    when bool_or(status in ('ready', 'served')) then 'partially_ready'
    when bool_or(status = 'preparing') then 'preparing'
    when bool_or(status = 'accepted') then 'accepted'
    else 'placed'
  end::public.order_status
  into v_new
  from public.order_items where order_id = p_order and status not in ('rejected', 'cancelled');

  if v_new is null then
    -- Every item was cancelled/rejected.
    v_new := 'cancelled';
  end if;
  if v_new is distinct from v_order.status then
    update public.orders set
      status = v_new,
      accepted_at = coalesce(accepted_at, case when v_new <> 'placed' then now() end),
      preparing_at = coalesce(preparing_at, case when v_new in ('preparing', 'partially_ready', 'ready', 'served') then now() end),
      ready_at = case when v_new in ('ready', 'served') then coalesce(ready_at, now()) else ready_at end,
      served_at = case when v_new = 'served' then now() else served_at end,
      cancelled_at = case when v_new = 'cancelled' then now() else cancelled_at end
    where id = p_order;
    insert into public.order_status_history (restaurant_id, branch_id, order_id, from_status, to_status, actor_type, actor_user_id)
    values (v_order.restaurant_id, v_order.branch_id, p_order, v_order.status, v_new, p_actor_type, auth.uid());
  end if;

  select stock_deduction_policy into v_policy from public.restaurant_settings where restaurant_id = v_order.restaurant_id;
  if v_policy = 'on_accept' then
    perform app.deduct_stock(p_order, array['accepted', 'preparing', 'ready', 'served']::public.order_item_status[]);
  elsif v_policy = 'on_ready' then
    perform app.deduct_stock(p_order, array['ready', 'served']::public.order_item_status[]);
  end if;
  perform app.refresh_table_status(v_order.table_session_id);
  return v_new;
end;
$$;

-- -----------------------------------------------------------------------------
-- place_order core: validates every line against the live menu and prices it
-- on the server. Clients send ids and quantities only.
--
-- p_items: [{ "menu_item_id": uuid, "variant_id": uuid|null, "quantity": int,
--             "addon_ids": [uuid], "instructions": text|null }]
-- -----------------------------------------------------------------------------
create or replace function app.place_order(
  p_session uuid,
  p_guest uuid,
  p_source public.order_source,
  p_idempotency_key text,
  p_items jsonb,
  p_notes text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_session public.table_sessions;
  v_settings public.restaurant_settings;
  v_restaurant public.restaurants;
  v_existing public.orders;
  v_order_id uuid;
  v_business_date date;
  v_counter integer;
  v_order_number text;
  v_line jsonb;
  v_item record;
  v_variant_id uuid;
  v_variant_name text;
  v_variant_price bigint;
  v_qty numeric;
  v_addons uuid[];
  v_addon_count integer;
  v_addon_sum bigint;
  v_group record;
  v_unit bigint;
  v_tax record;
  v_bps integer;
  v_line_subtotal bigint;
  v_line_tax bigint;
  v_line_total bigint;
  v_instructions text;
  v_order_item uuid;
  v_subtotal bigint := 0;
  v_tax_total bigint := 0;
  v_net_total bigint := 0;
  v_service bigint;
  v_line_no integer := 0;
begin
  if p_idempotency_key is null or length(p_idempotency_key) not between 8 and 100 then
    raise exception 'invalid_request' using detail = 'idempotency_key';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 50 then
    raise exception 'invalid_request' using detail = 'items';
  end if;
  if p_notes is not null and length(p_notes) > 500 then
    raise exception 'invalid_request' using detail = 'notes';
  end if;

  select * into v_session from public.table_sessions where id = p_session for update;
  if v_session.id is null then
    raise exception 'session_invalid';
  end if;

  -- Idempotency: a retried request returns the order it already created.
  select * into v_existing from public.orders where restaurant_id = v_session.restaurant_id and idempotency_key = p_idempotency_key;
  if v_existing.id is not null then
    if v_existing.table_session_id is distinct from p_session then
      raise exception 'idempotency_conflict';
    end if;
    return jsonb_build_object('order_id', v_existing.id, 'order_number', v_existing.order_number, 'total_minor', v_existing.total_minor, 'duplicate', true);
  end if;
  if v_session.status <> 'active' then
    raise exception 'session_closing';
  end if;

  select * into v_restaurant from public.restaurants where id = v_session.restaurant_id;
  if v_restaurant.status not in ('trial', 'active') then
    raise exception 'table_unavailable';
  end if;
  if exists (select 1 from public.branches b where b.id = v_session.branch_id and (not b.is_active or b.is_open_override is false)) then
    raise exception 'branch_closed';
  end if;
  select * into v_settings from public.restaurant_settings where restaurant_id = v_session.restaurant_id;

  -- Gap-free per-branch, per-business-day number (row lock serialises concurrent orders).
  v_business_date := app.branch_business_date(v_session.branch_id);
  insert into public.order_counters as c (branch_id, business_date, last_value)
  values (v_session.branch_id, v_business_date, 1)
  on conflict (branch_id, business_date) do update set last_value = c.last_value + 1
  returning last_value into v_counter;
  v_order_number := coalesce(v_settings.order_number_prefix, '') || lpad(v_counter::text, 3, '0');

  insert into public.orders (
    restaurant_id, branch_id, table_id, table_session_id, guest_id, order_number, business_date,
    order_type, source, status, idempotency_key, currency, prices_include_tax, notes, placed_by
  ) values (
    v_session.restaurant_id, v_session.branch_id, v_session.table_id, v_session.id, p_guest, v_order_number, v_business_date,
    'dine_in', p_source, 'placed', p_idempotency_key, v_restaurant.currency, coalesce(v_settings.prices_include_tax, false),
    nullif(trim(p_notes), ''), case when p_source = 'qr' then null else auth.uid() end
  )
  returning id into v_order_id;

  for v_line in select value from jsonb_array_elements(p_items)
  loop
    v_line_no := v_line_no + 1;
    if jsonb_typeof(v_line) <> 'object' then
      raise exception 'invalid_request' using detail = 'line ' || v_line_no;
    end if;

    select i.*, o.is_available as branch_available, o.price_minor as branch_price
    into v_item
    from public.menu_items i
    join public.menu_categories c on c.id = i.category_id and c.is_active
    left join public.menu_item_branch_overrides o on o.item_id = i.id and o.branch_id = v_session.branch_id
    where i.id = app.try_uuid(v_line ->> 'menu_item_id') and i.restaurant_id = v_session.restaurant_id and i.status = 'published';
    if v_item.id is null then
      raise exception 'item_unavailable' using detail = coalesce(v_line ->> 'menu_item_id', '');
    end if;
    if not v_item.is_available or v_item.branch_available is false then
      raise exception 'item_sold_out' using detail = v_item.name;
    end if;

    v_qty := case when jsonb_typeof(v_line -> 'quantity') = 'number' then (v_line ->> 'quantity')::numeric end;
    if v_qty is null or v_qty <> trunc(v_qty) or v_qty < 1 or v_qty > v_item.max_quantity_per_order then
      raise exception 'invalid_quantity' using detail = v_item.name;
    end if;

    -- Variant: required when the item has variants (default used when omitted).
    v_variant_id := null;
    v_variant_name := null;
    if exists (select 1 from public.menu_item_variants where item_id = v_item.id) then
      if nullif(v_line ->> 'variant_id', '') is null then
        select id, name, price_minor into v_variant_id, v_variant_name, v_variant_price from public.menu_item_variants where item_id = v_item.id and is_default;
      else
        select id, name, price_minor into v_variant_id, v_variant_name, v_variant_price from public.menu_item_variants
        where item_id = v_item.id and id = app.try_uuid(v_line ->> 'variant_id');
      end if;
      if v_variant_id is null then
        raise exception 'invalid_variant' using detail = v_item.name;
      end if;
      v_unit := v_variant_price;
    elsif nullif(v_line ->> 'variant_id', '') is not null then
      raise exception 'invalid_variant' using detail = v_item.name;
    else
      v_unit := coalesce(v_item.branch_price, v_item.price_minor);
    end if;

    -- Options: each must be available and belong to a group attached to the item.
    if v_line ? 'addon_ids' and jsonb_typeof(v_line -> 'addon_ids') not in ('array', 'null') then
      raise exception 'invalid_options' using detail = v_item.name;
    end if;
    select coalesce(array_agg(distinct app.try_uuid(x)), '{}') into v_addons
    from jsonb_array_elements_text(case when jsonb_typeof(v_line -> 'addon_ids') = 'array' then v_line -> 'addon_ids' else '[]'::jsonb end) x;
    if array_position(v_addons, null) is not null or cardinality(v_addons) > 30 then
      raise exception 'invalid_options' using detail = v_item.name;
    end if;
    select count(*), coalesce(sum(a.price_minor), 0) into v_addon_count, v_addon_sum
    from public.addons a
    join public.menu_item_addon_groups l on l.group_id = a.group_id and l.item_id = v_item.id
    where a.id = any (v_addons) and a.is_available;
    if v_addon_count <> cardinality(v_addons) then
      raise exception 'option_unavailable' using detail = v_item.name;
    end if;
    for v_group in
      select g.name, g.min_select, g.max_select, (select count(*) from public.addons a where a.group_id = g.id and a.id = any (v_addons)) as picked
      from public.menu_item_addon_groups l join public.addon_groups g on g.id = l.group_id
      where l.item_id = v_item.id
    loop
      if v_group.picked < v_group.min_select or (v_group.max_select is not null and v_group.picked > v_group.max_select) then
        raise exception 'invalid_options' using detail = v_item.name || ': ' || v_group.name;
      end if;
    end loop;

    v_instructions := case when v_item.allow_special_instructions then nullif(trim(left(v_line ->> 'instructions', 300)), '') end;

    -- Tax: the item's own active rule, else the restaurant default, else none.
    select t.name, t.rate_bps, t.components, t.hsn_sac_code into v_tax
    from public.tax_rules t
    where t.restaurant_id = v_session.restaurant_id and t.is_active
      and (t.id = v_item.tax_rule_id or (t.is_default and not exists (
        select 1 from public.tax_rules t2 where t2.id = v_item.tax_rule_id and t2.is_active)))
    order by (t.id = v_item.tax_rule_id) desc
    limit 1;
    v_bps := coalesce(v_tax.rate_bps, 0);

    v_line_subtotal := (v_unit + v_addon_sum) * v_qty::integer;
    if coalesce(v_settings.prices_include_tax, false) then
      v_line_tax := app.inclusive_tax(v_line_subtotal, v_bps);
      v_line_total := v_line_subtotal;
    else
      v_line_tax := app.apply_bps(v_line_subtotal, v_bps);
      v_line_total := v_line_subtotal + v_line_tax;
    end if;

    insert into public.order_items (
      restaurant_id, branch_id, order_id, menu_item_id, variant_id, station_id, name_snapshot, variant_name_snapshot,
      quantity, unit_price_minor, addons_unit_minor, line_subtotal_minor, tax_rate_bps, tax_minor, line_total_minor,
      tax_snapshot, special_instructions
    ) values (
      v_session.restaurant_id, v_session.branch_id, v_order_id, v_item.id, v_variant_id, v_item.station_id, v_item.name, v_variant_name,
      v_qty::integer, v_unit, v_addon_sum, v_line_subtotal, v_bps, v_line_tax, v_line_total,
      case when v_tax.name is null then '{}'::jsonb
           else jsonb_build_object('name', v_tax.name, 'rate_bps', v_tax.rate_bps, 'components', v_tax.components, 'hsn_sac_code', v_tax.hsn_sac_code) end,
      v_instructions
    )
    returning id into v_order_item;

    insert into public.order_item_customizations (restaurant_id, order_item_id, addon_id, kind, group_name_snapshot, name_snapshot, unit_price_minor)
    select v_session.restaurant_id, v_order_item, a.id, g.kind, g.name, a.name, a.price_minor
    from public.addons a join public.addon_groups g on g.id = a.group_id
    where a.id = any (v_addons);

    v_subtotal := v_subtotal + v_line_subtotal;
    v_tax_total := v_tax_total + v_line_tax;
    v_net_total := v_net_total + v_line_subtotal - case when coalesce(v_settings.prices_include_tax, false) then v_line_tax else 0 end;
  end loop;

  -- Service charge on the pre-tax amount.
  v_service := app.apply_bps(v_net_total, coalesce(v_settings.service_charge_bps, 0));
  update public.orders set
    subtotal_minor = v_subtotal,
    tax_minor = v_tax_total,
    service_charge_minor = v_service,
    total_minor = v_subtotal + case when prices_include_tax then 0 else v_tax_total end + v_service,
    estimated_ready_at = now() + make_interval(mins => coalesce(v_settings.kitchen_delay_minutes, 20))
  where id = v_order_id;

  -- One kitchen ticket per station (items without a station share one ticket).
  insert into public.kitchen_tickets (restaurant_id, branch_id, order_id, station_id)
  select distinct v_session.restaurant_id, v_session.branch_id, v_order_id, station_id
  from public.order_items where order_id = v_order_id;

  insert into public.order_status_history (restaurant_id, branch_id, order_id, from_status, to_status, actor_type, actor_user_id)
  values (v_session.restaurant_id, v_session.branch_id, v_order_id, null, 'placed',
          case when p_source = 'qr' then 'customer' else 'staff' end::public.actor_type, auth.uid());

  update public.table_sessions set last_activity_at = now() where id = v_session.id;
  perform app.refresh_table_status(v_session.id);

  return jsonb_build_object(
    'order_id', v_order_id,
    'order_number', v_order_number,
    'total_minor', (select total_minor from public.orders where id = v_order_id),
    'duplicate', false
  );
end;
$$;

-- Guest entry point (service_role only).
create or replace function public.place_guest_order(p_guest_token_hash text, p_idempotency_key text, p_items jsonb, p_notes text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_guest public.table_session_guests := app.guest_from_token(p_guest_token_hash);
begin
  if v_guest.status <> 'approved' then
    raise exception 'guest_pending';
  end if;
  return app.place_order(v_guest.session_id, v_guest.id, 'qr', p_idempotency_key, p_items, p_notes);
end;
$$;

-- Waiter entry point (authenticated, orders.manage).
create or replace function public.place_staff_order(p_session uuid, p_idempotency_key text, p_items jsonb, p_notes text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_session public.table_sessions;
begin
  select * into v_session from public.table_sessions where id = p_session;
  if v_session.id is null or not app.has_permission(v_session.restaurant_id, 'orders.manage', v_session.branch_id) then
    raise exception 'forbidden';
  end if;
  return app.place_order(p_session, null, 'waiter', p_idempotency_key, p_items, p_notes);
end;
$$;

-- -----------------------------------------------------------------------------
-- Staff transitions
-- -----------------------------------------------------------------------------

-- Whole-order actions: accept, reject, cancel, serve.
create or replace function public.set_order_status(p_order uuid, p_action text, p_reason text default null)
returns public.order_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
  v_item record;
begin
  select * into v_order from public.orders where id = p_order for update;
  if v_order.id is null then
    raise exception 'forbidden';
  end if;
  if p_action in ('accept', 'reject') then
    if not (app.has_permission(v_order.restaurant_id, 'kitchen.update', v_order.branch_id)
            or app.has_permission(v_order.restaurant_id, 'orders.manage', v_order.branch_id)) then
      raise exception 'forbidden';
    end if;
    if v_order.status <> 'placed' then
      raise exception 'invalid_transition';
    end if;
  elsif p_action = 'cancel' then
    if not app.has_permission(v_order.restaurant_id, 'orders.manage', v_order.branch_id) then
      raise exception 'forbidden';
    end if;
    if v_order.status not in ('placed', 'accepted', 'preparing', 'partially_ready', 'ready') then
      raise exception 'invalid_transition';
    end if;
  elsif p_action = 'serve' then
    if not (app.has_permission(v_order.restaurant_id, 'orders.manage', v_order.branch_id)
            or app.has_permission(v_order.restaurant_id, 'service.handle', v_order.branch_id)) then
      raise exception 'forbidden';
    end if;
    if v_order.status not in ('ready', 'partially_ready') then
      raise exception 'invalid_transition';
    end if;
  else
    raise exception 'invalid_request' using detail = 'action';
  end if;
  if p_action in ('reject', 'cancel') and (p_reason is null or length(trim(p_reason)) = 0 or length(p_reason) > 200) then
    raise exception 'reason_required';
  end if;

  if p_action = 'accept' then
    update public.order_items set status = 'accepted' where order_id = p_order and status = 'pending';
    update public.kitchen_tickets set status = 'accepted', accepted_at = now() where order_id = p_order and status = 'pending';
    return app.recompute_order_status(p_order);
  elsif p_action = 'serve' then
    update public.order_items set status = 'served', served_at = now() where order_id = p_order and status = 'ready';
    update public.kitchen_tickets set status = 'served', bumped_at = now() where order_id = p_order and status = 'ready';
    return app.recompute_order_status(p_order);
  end if;

  -- reject / cancel: stop every unserved item and put back consumed stock.
  for v_item in select id from public.order_items where order_id = p_order and status not in ('served', 'rejected', 'cancelled') and stock_deducted_at is not null
  loop
    perform app.reverse_stock(v_item.id);
  end loop;
  update public.order_items
     set status = case when p_action = 'reject' then 'rejected' else 'cancelled' end::public.order_item_status
   where order_id = p_order and status not in ('served', 'rejected', 'cancelled');
  update public.kitchen_tickets
     set status = case when p_action = 'reject' then 'rejected' else 'cancelled' end::public.order_item_status
   where order_id = p_order and status not in ('served', 'rejected', 'cancelled');
  update public.orders set
    status = case when p_action = 'reject' then 'rejected' else 'cancelled' end::public.order_status,
    rejection_reason = trim(p_reason),
    cancelled_at = now()
  where id = p_order;
  insert into public.order_status_history (restaurant_id, branch_id, order_id, from_status, to_status, actor_type, actor_user_id, reason)
  values (v_order.restaurant_id, v_order.branch_id, p_order, v_order.status,
          case when p_action = 'reject' then 'rejected' else 'cancelled' end, 'staff', auth.uid(), trim(p_reason));
  perform app.refresh_table_status(v_order.table_session_id);
  return (select status from public.orders where id = p_order);
end;
$$;

-- Kitchen display: progress one station ticket (and its items).
create or replace function public.set_ticket_status(p_ticket uuid, p_status public.order_item_status)
returns public.order_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ticket public.kitchen_tickets;
  v_order public.orders;
begin
  select * into v_ticket from public.kitchen_tickets where id = p_ticket for update;
  if v_ticket.id is null or not app.has_permission(v_ticket.restaurant_id, 'kitchen.update', v_ticket.branch_id) then
    raise exception 'forbidden';
  end if;
  select * into v_order from public.orders where id = v_ticket.order_id for update;
  if v_order.status in ('completed', 'rejected', 'cancelled') then
    raise exception 'invalid_transition';
  end if;
  if not (
    (v_ticket.status = 'pending' and p_status = 'accepted')
    or (v_ticket.status in ('pending', 'accepted') and p_status = 'preparing')
    or (v_ticket.status in ('accepted', 'preparing') and p_status = 'ready')
    or (v_ticket.status = 'ready' and p_status = 'preparing') -- recall a ticket bumped by mistake
  ) then
    raise exception 'invalid_transition';
  end if;

  update public.kitchen_tickets set
    status = p_status,
    accepted_at = coalesce(accepted_at, now()),
    ready_at = case when p_status = 'ready' then now() else null end
  where id = p_ticket;
  update public.order_items set
    status = p_status,
    prep_started_at = case when p_status = 'preparing' then coalesce(prep_started_at, now()) else prep_started_at end,
    ready_at = case when p_status = 'ready' then now() when p_status = 'preparing' then null else ready_at end
  where order_id = v_ticket.order_id
    and station_id is not distinct from v_ticket.station_id
    and status in ('pending', 'accepted', 'preparing', 'ready');
  return app.recompute_order_status(v_ticket.order_id);
end;
$$;

-- Approve or reject a guest device (when restaurant_settings.require_waiter_approval).
create or replace function public.set_guest_status(p_guest uuid, p_status public.guest_status)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_guest public.table_session_guests;
begin
  select * into v_guest from public.table_session_guests where id = p_guest for update;
  if v_guest.id is null or not (app.has_permission(v_guest.restaurant_id, 'tables.sessions', v_guest.branch_id)
                                or app.has_permission(v_guest.restaurant_id, 'service.handle', v_guest.branch_id)) then
    raise exception 'forbidden';
  end if;
  if p_status not in ('approved', 'rejected') or v_guest.status <> 'pending' then
    raise exception 'invalid_transition';
  end if;
  update public.table_session_guests set status = p_status, approved_by = auth.uid(), approved_at = now() where id = p_guest;
  perform app.broadcast_session_event(v_guest.session_id, 'guest_updated', jsonb_build_object('guest_id', p_guest, 'status', p_status, 'at', now()));
end;
$$;

-- Close a table once nothing is still being prepared or waiting to be served.
-- Billing (Phase 5) will additionally require the session's invoice to be settled.
create or replace function public.close_table_session(p_session uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_session public.table_sessions;
begin
  select * into v_session from public.table_sessions where id = p_session for update;
  if v_session.id is null or not app.has_permission(v_session.restaurant_id, 'tables.sessions', v_session.branch_id) then
    raise exception 'forbidden';
  end if;
  if v_session.status not in ('active', 'closing') then
    raise exception 'invalid_transition';
  end if;
  if exists (select 1 from public.orders where table_session_id = p_session and status in ('placed', 'accepted', 'preparing', 'partially_ready', 'ready')) then
    raise exception 'orders_in_progress';
  end if;
  update public.table_sessions set status = 'closed', closed_at = now(), closed_by = auth.uid() where id = p_session;
  update public.table_session_guests set status = 'expired', expires_at = least(expires_at, now()) where session_id = p_session and status in ('pending', 'approved');
  update public.service_requests set status = 'cancelled' where table_session_id = p_session and status in ('open', 'acknowledged');
  perform app.refresh_table_status(p_session);
  perform app.broadcast_session_event(p_session, 'session_closed', jsonb_build_object('at', now()));
end;
$$;

-- -----------------------------------------------------------------------------
-- Service requests
-- -----------------------------------------------------------------------------
create or replace function public.create_guest_service_request(p_guest_token_hash text, p_type public.service_request_type, p_note text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_guest public.table_session_guests := app.guest_from_token(p_guest_token_hash);
  v_session public.table_sessions;
  v_id uuid;
begin
  if v_guest.status <> 'approved' then
    raise exception 'guest_pending';
  end if;
  if p_note is not null and length(p_note) > 200 then
    raise exception 'invalid_request' using detail = 'note';
  end if;
  if p_type = 'bill' and not coalesce((select allow_customer_bill_request from public.restaurant_settings where restaurant_id = v_guest.restaurant_id), true) then
    raise exception 'bill_request_disabled';
  end if;
  select * into v_session from public.table_sessions where id = v_guest.session_id;
  -- One open request per type per session (unique index); repeats return the open one.
  select id into v_id from public.service_requests where table_session_id = v_session.id and type = p_type and status in ('open', 'acknowledged');
  if v_id is null then
    insert into public.service_requests (restaurant_id, branch_id, table_id, table_session_id, guest_id, type, note)
    values (v_session.restaurant_id, v_session.branch_id, v_session.table_id, v_session.id, v_guest.id, p_type, nullif(trim(p_note), ''))
    returning id into v_id;
    perform app.refresh_table_status(v_session.id);
  end if;
  return v_id;
end;
$$;

create or replace function public.update_service_request(p_request uuid, p_status public.service_request_status)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.service_requests;
begin
  select * into v_request from public.service_requests where id = p_request for update;
  if v_request.id is null or not app.has_permission(v_request.restaurant_id, 'service.handle', v_request.branch_id) then
    raise exception 'forbidden';
  end if;
  if not ((v_request.status = 'open' and p_status in ('acknowledged', 'completed', 'cancelled'))
          or (v_request.status = 'acknowledged' and p_status in ('completed', 'cancelled'))) then
    raise exception 'invalid_transition';
  end if;
  update public.service_requests set
    status = p_status,
    acknowledged_by = case when p_status = 'acknowledged' or acknowledged_by is null then auth.uid() else acknowledged_by end,
    acknowledged_at = coalesce(acknowledged_at, now()),
    completed_by = case when p_status = 'completed' then auth.uid() end,
    completed_at = case when p_status = 'completed' then now() end
  where id = p_request;
  perform app.refresh_table_status(v_request.table_session_id);
end;
$$;

-- -----------------------------------------------------------------------------
-- Guest read model (service_role only): everything the guest page shows.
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
    'orders', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o.id, 'number', o.order_number, 'status', o.status, 'placed_at', o.placed_at,
        'estimated_ready_at', o.estimated_ready_at, 'subtotal_minor', o.subtotal_minor, 'tax_minor', o.tax_minor,
        'service_charge_minor', o.service_charge_minor, 'total_minor', o.total_minor, 'prices_include_tax', o.prices_include_tax,
        'rejection_reason', o.rejection_reason, 'mine', o.guest_id = v_guest.id,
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
-- Grants
-- -----------------------------------------------------------------------------
revoke all on function public.open_guest_session(text, text, text, text) from public, anon, authenticated;
revoke all on function public.place_guest_order(text, text, jsonb, text) from public, anon, authenticated;
revoke all on function public.create_guest_service_request(text, public.service_request_type, text) from public, anon, authenticated;
revoke all on function public.guest_session_state(text) from public, anon, authenticated;
grant execute on function public.open_guest_session(text, text, text, text) to service_role;
grant execute on function public.place_guest_order(text, text, jsonb, text) to service_role;
grant execute on function public.create_guest_service_request(text, public.service_request_type, text) to service_role;
grant execute on function public.guest_session_state(text) to service_role;

revoke all on function public.open_table_session(uuid, integer) from public, anon;
revoke all on function public.place_staff_order(uuid, text, jsonb, text) from public, anon;
revoke all on function public.set_order_status(uuid, text, text) from public, anon;
revoke all on function public.set_ticket_status(uuid, public.order_item_status) from public, anon;
revoke all on function public.set_guest_status(uuid, public.guest_status) from public, anon;
revoke all on function public.close_table_session(uuid) from public, anon;
revoke all on function public.update_service_request(uuid, public.service_request_status) from public, anon;
grant execute on function public.open_table_session(uuid, integer) to authenticated;
grant execute on function public.place_staff_order(uuid, text, jsonb, text) to authenticated;
grant execute on function public.set_order_status(uuid, text, text) to authenticated;
grant execute on function public.set_ticket_status(uuid, public.order_item_status) to authenticated;
grant execute on function public.set_guest_status(uuid, public.guest_status) to authenticated;
grant execute on function public.close_table_session(uuid) to authenticated;
grant execute on function public.update_service_request(uuid, public.service_request_status) to authenticated;
-- app.* helpers are not callable through the Data API: only the public schema is exposed.
