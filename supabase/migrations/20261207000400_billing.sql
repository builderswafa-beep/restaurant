-- =============================================================================
-- DineOS · Phase 5 · POS, Invoices, Cash Registers, Payments, Refunds, Webhooks
-- All billing mutations run as SECURITY DEFINER RPCs with explicit permission
-- checks; RLS on billing tables remains read-only for staff.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Helpers: fiscal year, gap-free invoice numbers, invoice recalculation
-- -----------------------------------------------------------------------------
create or replace function app.fiscal_year_for(p_ts timestamptz default now())
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_year integer := extract(year from p_ts at time zone 'UTC')::integer;
  v_month integer := extract(month from p_ts at time zone 'UTC')::integer;
  v_start integer;
begin
  -- April–March fiscal year (e.g. 2026-27)
  v_start := case when v_month >= 4 then v_year else v_year - 1 end;
  return v_start::text || '-' || lpad(((v_start + 1) % 100)::text, 2, '0');
end;
$$;

create or replace function app.next_invoice_number(p_restaurant_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_fy text := app.fiscal_year_for(now());
  v_seq integer;
  v_prefix text;
begin
  select coalesce(nullif(trim(invoice_prefix), ''), 'INV')
    into v_prefix
  from public.restaurant_settings
  where restaurant_id = p_restaurant_id;

  insert into public.invoice_counters (restaurant_id, fiscal_year, last_value)
  values (p_restaurant_id, v_fy, 1)
  on conflict (restaurant_id, fiscal_year)
  do update set last_value = public.invoice_counters.last_value + 1
  returning last_value into v_seq;

  return v_prefix || '-' || v_fy || '-' || lpad(v_seq::text, 4, '0');
end;
$$;

create or replace function app.recalculate_invoice(p_invoice_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inv public.invoices;
  v_settings public.restaurant_settings;
  v_subtotal bigint := 0;
  v_item_tax bigint := 0;
  v_item_discount bigint := 0;
  v_invoice_discount bigint := 0;
  v_total_discount bigint := 0;
  v_taxable_ratio numeric := 1;
  v_net_subtotal bigint := 0;
  v_tax bigint := 0;
  v_service_charge bigint := 0;
  v_total bigint := 0;
  v_breakdown jsonb := '[]'::jsonb;
begin
  select * into v_inv from public.invoices where id = p_invoice_id for update;
  if v_inv.id is null or v_inv.status <> 'draft' then
    return;
  end if;

  select * into v_settings from public.restaurant_settings where restaurant_id = v_inv.restaurant_id;

  select
    coalesce(sum(round(unit_price_minor * quantity)::bigint), 0),
    coalesce(sum(discount_minor), 0),
    coalesce(sum(tax_minor), 0)
  into v_subtotal, v_item_discount, v_item_tax
  from public.invoice_items
  where invoice_id = p_invoice_id and not is_complimentary;

  select coalesce(sum(amount_minor), 0)
    into v_invoice_discount
  from public.invoice_discounts
  where invoice_id = p_invoice_id;

  v_total_discount := least(v_subtotal, v_item_discount + v_invoice_discount);
  v_net_subtotal := greatest(0, v_subtotal - v_total_discount);

  if v_subtotal > 0 and v_total_discount > v_item_discount then
    v_taxable_ratio := greatest(0::numeric, (v_subtotal - v_total_discount)::numeric / greatest(1, v_subtotal - v_item_discount)::numeric);
    v_tax := round(v_item_tax * v_taxable_ratio)::bigint;
  else
    v_tax := v_item_tax;
  end if;

  if coalesce(v_settings.service_charge_bps, 0) > 0 and v_net_subtotal > 0 then
    v_service_charge := ((v_net_subtotal * v_settings.service_charge_bps) + 5000) / 10000;
  end if;

  if v_inv.prices_include_tax then
    v_total := greatest(0, v_net_subtotal + v_service_charge);
  else
    v_total := greatest(0, v_net_subtotal + v_tax + v_service_charge);
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'name', grp.tax_name,
    'rate_bps', grp.tax_rate_bps,
    'amount_minor', round(grp.raw_tax * v_taxable_ratio)::bigint
  ) order by grp.tax_name), '[]'::jsonb)
  into v_breakdown
  from (
    select
      coalesce(nullif(tax_snapshot->>'name', ''), 'Tax') as tax_name,
      tax_rate_bps,
      sum(tax_minor) as raw_tax
    from public.invoice_items
    where invoice_id = p_invoice_id and not is_complimentary and tax_minor > 0
    group by coalesce(nullif(tax_snapshot->>'name', ''), 'Tax'), tax_rate_bps
  ) grp;

  update public.invoices
     set subtotal_minor = v_subtotal,
         discount_minor = v_total_discount,
         service_charge_minor = v_service_charge,
         tax_minor = v_tax,
         total_minor = v_total,
         tax_breakdown = v_breakdown
   where id = p_invoice_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- Update app.refresh_table_status and close_table_session for billing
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
      when exists (
        select 1 from public.invoices inv
        where inv.table_session_id = p_session and inv.status in ('issued', 'partially_paid')
      ) then 'payment_pending'
      when exists (
        select 1 from public.service_requests s
        where s.table_session_id = p_session and s.type = 'bill' and s.status in ('open', 'acknowledged')
      ) then 'bill_requested'
      when bool_or(o.status = 'placed') then 'ordering'
      when bool_or(o.status in ('accepted', 'preparing')) then 'preparing'
      when bool_or(o.status = 'served') then 'served'
      else 'occupied'
    end::public.table_status
    into v_status
    from public.orders o
    where o.table_session_id = p_session and o.status not in ('rejected', 'cancelled');

    if v_status is null then
      v_status := case
        when exists (
          select 1 from public.invoices inv
          where inv.table_session_id = p_session and inv.status in ('issued', 'partially_paid')
        ) then 'payment_pending'
        when exists (
          select 1 from public.service_requests s
          where s.table_session_id = p_session and s.type = 'bill' and s.status in ('open', 'acknowledged')
        ) then 'bill_requested'
        else 'occupied'
      end;
    end if;
  end if;
  update public.restaurant_tables
     set status = v_status, status_changed_at = now()
   where id = v_session.table_id and status is distinct from v_status and status <> 'disabled';
end;
$$;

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
  -- Require every open invoice on the session to be settled, and every
  -- non-cancelled, non-complimentary order item to be covered by a paid invoice.
  if exists (
    select 1 from public.invoices
    where table_session_id = p_session and status in ('draft', 'issued', 'partially_paid')
  ) then
    raise exception 'unpaid_bill';
  end if;
  if exists (
    select 1
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    where o.table_session_id = p_session
      and o.status not in ('rejected', 'cancelled')
      and oi.status not in ('rejected', 'cancelled')
      and not oi.is_complimentary
      and oi.line_total_minor > 0
      and not exists (
        select 1
        from public.invoice_items ii
        join public.invoices inv on inv.id = ii.invoice_id
        where ii.order_item_id = oi.id
          and inv.status = 'paid'
      )
  ) then
    raise exception 'unpaid_bill';
  end if;

  update public.table_sessions set status = 'closed', closed_at = now(), closed_by = auth.uid() where id = p_session;
  update public.table_session_guests set status = 'expired', expires_at = least(expires_at, now()) where session_id = p_session and status in ('pending', 'approved');
  update public.service_requests set status = 'cancelled' where table_session_id = p_session and status in ('open', 'acknowledged');
  perform app.refresh_table_status(p_session);
  perform app.broadcast_session_event(p_session, 'session_closed', jsonb_build_object('at', now()));
end;
$$;

-- -----------------------------------------------------------------------------
-- Cash register sessions
-- -----------------------------------------------------------------------------
create or replace function public.open_cash_register(
  p_branch_id uuid,
  p_register_name text default 'Main',
  p_opening_float_minor bigint default 0,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_branch public.branches;
  v_name text := coalesce(nullif(trim(p_register_name), ''), 'Main');
  v_id uuid;
begin
  select * into v_branch from public.branches where id = p_branch_id;
  if v_branch.id is null or not app.has_permission(v_branch.restaurant_id, 'cash.manage', v_branch.id) then
    raise exception 'forbidden';
  end if;
  if p_opening_float_minor < 0 then
    raise exception 'invalid_request';
  end if;
  if exists (
    select 1 from public.cash_register_sessions
    where branch_id = p_branch_id and register_name = v_name and status = 'open'
  ) then
    raise exception 'register_already_open';
  end if;

  insert into public.cash_register_sessions (
    restaurant_id, branch_id, register_name, opened_by, opening_float_minor, notes
  )
  values (
    v_branch.restaurant_id, v_branch.id, v_name, auth.uid(), p_opening_float_minor, nullif(trim(p_notes), '')
  )
  returning id into v_id;

  return v_id;
end;
$$;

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
  where p.cash_session_id = p_session_id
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

-- -----------------------------------------------------------------------------
-- Create / update session invoice, POS takeaway order+invoice, discounts, split
-- -----------------------------------------------------------------------------
create or replace function public.create_session_invoice(
  p_session_id uuid,
  p_bill_to_name text default null,
  p_bill_to_tax_id text default null,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_session public.table_sessions;
  v_rest public.restaurants;
  v_settings public.restaurant_settings;
  v_invoice_id uuid;
  v_inserted integer := 0;
begin
  select * into v_session from public.table_sessions where id = p_session_id for update;
  if v_session.id is null or not app.has_permission(v_session.restaurant_id, 'billing.manage', v_session.branch_id) then
    raise exception 'forbidden';
  end if;
  if v_session.status not in ('active', 'closing') then
    raise exception 'invalid_transition';
  end if;

  select * into v_rest from public.restaurants where id = v_session.restaurant_id;
  select * into v_settings from public.restaurant_settings where restaurant_id = v_session.restaurant_id;

  -- Reuse an unsplit draft invoice for this session if one exists.
  select id into v_invoice_id
  from public.invoices
  where table_session_id = p_session_id
    and status = 'draft'
    and split_group_id is null
  order by created_at desc
  limit 1;

  if v_invoice_id is null then
    -- Ensure there is at least one unbilled item before creating a new invoice.
    if not exists (
      select 1
      from public.order_items oi
      join public.orders o on o.id = oi.order_id
      where o.table_session_id = p_session_id
        and o.status not in ('rejected', 'cancelled')
        and oi.status not in ('rejected', 'cancelled')
        and not exists (
          select 1
          from public.invoice_items ii
          join public.invoices inv on inv.id = ii.invoice_id
          where ii.order_item_id = oi.id
            and inv.status not in ('void', 'refunded')
        )
    ) then
      raise exception 'nothing_to_bill';
    end if;

    insert into public.invoices (
      restaurant_id, branch_id, table_session_id,
      bill_to_name, bill_to_tax_id, currency,
      prices_include_tax, notes, created_by
    )
    values (
      v_session.restaurant_id, v_session.branch_id, p_session_id,
      nullif(trim(p_bill_to_name), ''), nullif(trim(p_bill_to_tax_id), ''),
      v_rest.currency, coalesce(v_settings.prices_include_tax, false),
      nullif(trim(p_notes), ''), auth.uid()
    )
    returning id into v_invoice_id;
  else
    update public.invoices
       set bill_to_name = coalesce(nullif(trim(p_bill_to_name), ''), bill_to_name),
           bill_to_tax_id = coalesce(nullif(trim(p_bill_to_tax_id), ''), bill_to_tax_id),
           notes = coalesce(nullif(trim(p_notes), ''), notes)
     where id = v_invoice_id;
  end if;

  with inserted_rows as (
    insert into public.invoice_items (
      restaurant_id, invoice_id, order_item_id, description,
      quantity, unit_price_minor, discount_minor,
      tax_rate_bps, tax_minor, total_minor, tax_snapshot, is_complimentary
    )
    select
      v_session.restaurant_id,
      v_invoice_id,
      oi.id,
      case
        when oi.variant_name_snapshot is not null and oi.variant_name_snapshot <> ''
          then oi.name_snapshot || ' (' || oi.variant_name_snapshot || ')'
        else oi.name_snapshot
      end,
      oi.quantity,
      oi.unit_price_minor + oi.addons_unit_minor,
      oi.discount_minor,
      oi.tax_rate_bps,
      oi.tax_minor,
      oi.line_total_minor,
      oi.tax_snapshot,
      oi.is_complimentary
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    where o.table_session_id = p_session_id
      and o.status not in ('rejected', 'cancelled')
      and oi.status not in ('rejected', 'cancelled')
      and not exists (
        select 1
        from public.invoice_items ii
        join public.invoices inv on inv.id = ii.invoice_id
        where ii.order_item_id = oi.id
          and inv.status not in ('void', 'refunded')
      )
    order by oi.created_at, oi.id
    returning id
  )
  select count(*) into v_inserted from inserted_rows;

  perform app.recalculate_invoice(v_invoice_id);
  return v_invoice_id;
end;
$$;

create or replace function public.create_order_invoice(
  p_order_id uuid,
  p_bill_to_name text default null,
  p_bill_to_tax_id text default null,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
  v_rest public.restaurants;
  v_settings public.restaurant_settings;
  v_invoice_id uuid;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if v_order.id is null or not app.has_permission(v_order.restaurant_id, 'billing.manage', v_order.branch_id) then
    raise exception 'forbidden';
  end if;
  if v_order.status in ('rejected', 'cancelled') then
    raise exception 'invalid_transition';
  end if;

  if v_order.table_session_id is not null then
    return public.create_session_invoice(v_order.table_session_id, p_bill_to_name, p_bill_to_tax_id, p_notes);
  end if;

  -- Check if an active invoice already exists for this takeaway order's items.
  select inv.id into v_invoice_id
  from public.invoices inv
  join public.invoice_items ii on ii.invoice_id = inv.id
  join public.order_items oi on oi.id = ii.order_item_id
  where oi.order_id = p_order_id
    and inv.status not in ('void', 'refunded')
  limit 1;

  if v_invoice_id is not null then
    return v_invoice_id;
  end if;

  select * into v_rest from public.restaurants where id = v_order.restaurant_id;
  select * into v_settings from public.restaurant_settings where restaurant_id = v_order.restaurant_id;

  insert into public.invoices (
    restaurant_id, branch_id, table_session_id,
    bill_to_name, bill_to_tax_id, currency,
    prices_include_tax, notes, created_by
  )
  values (
    v_order.restaurant_id, v_order.branch_id, null,
    nullif(trim(p_bill_to_name), ''), nullif(trim(p_bill_to_tax_id), ''),
    v_rest.currency, coalesce(v_settings.prices_include_tax, false),
    nullif(trim(p_notes), ''), auth.uid()
  )
  returning id into v_invoice_id;

  insert into public.invoice_items (
    restaurant_id, invoice_id, order_item_id, description,
    quantity, unit_price_minor, discount_minor,
    tax_rate_bps, tax_minor, total_minor, tax_snapshot, is_complimentary
  )
  select
    v_order.restaurant_id,
    v_invoice_id,
    oi.id,
    case
      when oi.variant_name_snapshot is not null and oi.variant_name_snapshot <> ''
        then oi.name_snapshot || ' (' || oi.variant_name_snapshot || ')'
      else oi.name_snapshot
    end,
    oi.quantity,
    oi.unit_price_minor + oi.addons_unit_minor,
    oi.discount_minor,
    oi.tax_rate_bps,
    oi.tax_minor,
    oi.line_total_minor,
    oi.tax_snapshot,
    oi.is_complimentary
  from public.order_items oi
  where oi.order_id = p_order_id
    and oi.status not in ('rejected', 'cancelled')
  order by oi.created_at, oi.id;

  perform app.recalculate_invoice(v_invoice_id);
  return v_invoice_id;
end;
$$;

create or replace function public.place_pos_order(
  p_branch_id uuid,
  p_items jsonb,
  p_idempotency_key text,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_branch public.branches;
  v_restaurant public.restaurants;
  v_settings public.restaurant_settings;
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
  v_service bigint := 0;
  v_line_no integer := 0;
begin
  select * into v_branch from public.branches where id = p_branch_id;
  if v_branch.id is null or not app.has_permission(v_branch.restaurant_id, 'orders.manage', v_branch.id) then
    raise exception 'forbidden';
  end if;
  if not v_branch.is_active or v_branch.is_open_override is false then
    raise exception 'branch_closed';
  end if;
  if p_idempotency_key is null or length(p_idempotency_key) not between 8 and 100 then
    raise exception 'invalid_request' using detail = 'idempotency_key';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 50 then
    raise exception 'invalid_request' using detail = 'items';
  end if;

  select * into v_existing from public.orders where restaurant_id = v_branch.restaurant_id and idempotency_key = p_idempotency_key;
  if v_existing.id is not null then
    return v_existing.id;
  end if;

  select * into v_restaurant from public.restaurants where id = v_branch.restaurant_id;
  if v_restaurant.status not in ('trial', 'active') then
    raise exception 'table_unavailable';
  end if;
  select * into v_settings from public.restaurant_settings where restaurant_id = v_branch.restaurant_id;

  v_business_date := app.branch_business_date(v_branch.id);
  insert into public.order_counters as c (branch_id, business_date, last_value)
  values (v_branch.id, v_business_date, 1)
  on conflict (branch_id, business_date) do update set last_value = c.last_value + 1
  returning last_value into v_counter;
  v_order_number := coalesce(v_settings.order_number_prefix, '') || lpad(v_counter::text, 3, '0');

  insert into public.orders (
    restaurant_id, branch_id, table_id, table_session_id, guest_id, order_number, business_date,
    order_type, source, status, idempotency_key, currency, prices_include_tax, notes, placed_by
  ) values (
    v_branch.restaurant_id, v_branch.id, null, null, null, v_order_number, v_business_date,
    'takeaway', 'pos', 'placed', p_idempotency_key, v_restaurant.currency, coalesce(v_settings.prices_include_tax, false),
    nullif(trim(p_notes), ''), auth.uid()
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
    left join public.menu_item_branch_overrides o on o.item_id = i.id and o.branch_id = v_branch.id
    where i.id = app.try_uuid(v_line ->> 'menu_item_id') and i.restaurant_id = v_branch.restaurant_id and i.status = 'published';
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

    select coalesce(array_agg(distinct app.try_uuid(x)), '{}') into v_addons
    from jsonb_array_elements_text(case when jsonb_typeof(v_line -> 'addon_ids') = 'array' then v_line -> 'addon_ids' else '[]'::jsonb end) x;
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

    select t.name, t.rate_bps, t.components, t.hsn_sac_code into v_tax
    from public.tax_rules t
    where t.restaurant_id = v_branch.restaurant_id and t.is_active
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
      v_branch.restaurant_id, v_branch.id, v_order_id, v_item.id, v_variant_id, v_item.station_id, v_item.name, v_variant_name,
      v_qty::integer, v_unit, v_addon_sum, v_line_subtotal, v_bps, v_line_tax, v_line_total,
      case when v_tax.name is null then '{}'::jsonb
           else jsonb_build_object('name', v_tax.name, 'rate_bps', v_tax.rate_bps, 'components', v_tax.components, 'hsn_sac_code', v_tax.hsn_sac_code) end,
      v_instructions
    )
    returning id into v_order_item;

    insert into public.order_item_customizations (restaurant_id, order_item_id, addon_id, kind, group_name_snapshot, name_snapshot, unit_price_minor)
    select v_branch.restaurant_id, v_order_item, a.id, g.kind, g.name, a.name, a.price_minor
    from public.addons a join public.addon_groups g on g.id = a.group_id
    where a.id = any (v_addons);

    v_subtotal := v_subtotal + v_line_subtotal;
    v_tax_total := v_tax_total + v_line_tax;
    v_net_total := v_net_total + v_line_subtotal - case when coalesce(v_settings.prices_include_tax, false) then v_line_tax else 0 end;
  end loop;

  v_service := app.apply_bps(v_net_total, coalesce(v_settings.service_charge_bps, 0));
  update public.orders
     set subtotal_minor = v_subtotal,
         tax_minor = v_tax_total,
         service_charge_minor = v_service,
         total_minor = v_subtotal + case when coalesce(v_settings.prices_include_tax, false) then 0 else v_tax_total end + v_service
   where id = v_order_id;

  insert into public.kitchen_tickets (restaurant_id, branch_id, order_id, station_id)
  select distinct v_branch.restaurant_id, v_branch.id, v_order_id, oi.station_id
  from public.order_items oi
  where oi.order_id = v_order_id;

  insert into public.order_status_history (restaurant_id, branch_id, order_id, from_status, to_status, actor_type, actor_user_id)
  values (v_branch.restaurant_id, v_branch.id, v_order_id, null, 'placed', 'staff'::public.actor_type, auth.uid());

  return v_order_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- Discounts & coupons on draft invoices
-- -----------------------------------------------------------------------------
create or replace function public.apply_invoice_discount(
  p_invoice_id uuid,
  p_discount_type public.discount_type,
  p_value integer,
  p_reason text default null,
  p_coupon_code text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inv public.invoices;
  v_coupon public.coupons;
  v_type public.discount_type := p_discount_type;
  v_val integer := p_value;
  v_amount bigint := 0;
  v_requires_approval boolean := false;
  v_can_approve boolean := false;
  v_discount_id uuid;
begin
  select * into v_inv from public.invoices where id = p_invoice_id for update;
  if v_inv.id is null or not app.has_permission(v_inv.restaurant_id, 'billing.discount', v_inv.branch_id) then
    raise exception 'forbidden';
  end if;
  if v_inv.status <> 'draft' then
    raise exception 'invalid_transition';
  end if;

  if p_coupon_code is not null and trim(p_coupon_code) <> '' then
    select * into v_coupon
    from public.coupons
    where restaurant_id = v_inv.restaurant_id
      and code = upper(trim(p_coupon_code))
      and is_active = true;
    if v_coupon.id is null then
      raise exception 'coupon_invalid';
    end if;
    if (v_coupon.starts_at is not null and now() < v_coupon.starts_at)
       or (v_coupon.ends_at is not null and now() > v_coupon.ends_at) then
      raise exception 'coupon_expired';
    end if;
    if v_coupon.usage_limit is not null and v_coupon.used_count >= v_coupon.usage_limit then
      raise exception 'coupon_limit_reached';
    end if;
    if v_inv.subtotal_minor < v_coupon.min_order_minor then
      raise exception 'coupon_min_order';
    end if;
    if v_coupon.requires_customer and v_inv.customer_id is null then
      raise exception 'customer_required';
    end if;
    v_type := v_coupon.discount_type;
    v_val := v_coupon.value;
  end if;

  if v_val is null or v_val <= 0 then
    raise exception 'invalid_request';
  end if;
  if v_type = 'percentage' and v_val > 10000 then
    raise exception 'invalid_request';
  end if;

  if v_type = 'percentage' then
    v_amount := ((v_inv.subtotal_minor * v_val) + 5000) / 10000;
  else
    v_amount := v_val;
  end if;

  if v_coupon.id is not null and v_coupon.max_discount_minor is not null then
    v_amount := least(v_amount, v_coupon.max_discount_minor);
  end if;
  v_amount := least(v_amount, greatest(0, v_inv.subtotal_minor - v_inv.discount_minor));

  -- Discounts over 20% require billing.approve_discount unless using a valid coupon.
  v_can_approve := app.has_permission(v_inv.restaurant_id, 'billing.approve_discount', v_inv.branch_id);
  if v_coupon.id is null and v_inv.subtotal_minor > 0 and (v_amount * 10000 / v_inv.subtotal_minor) > 2000 and not v_can_approve then
    v_requires_approval := true;
  end if;

  insert into public.invoice_discounts (
    restaurant_id, invoice_id, coupon_id, discount_type, value, amount_minor,
    reason, requires_approval, approved_by, approved_at, created_by
  )
  values (
    v_inv.restaurant_id, v_inv.id, v_coupon.id, v_type, v_val, v_amount,
    coalesce(nullif(trim(p_reason), ''), case when v_coupon.id is not null then 'Coupon ' || v_coupon.code else 'Staff discount' end),
    v_requires_approval,
    case when not v_requires_approval then auth.uid() else null end,
    case when not v_requires_approval then now() else null end,
    auth.uid()
  )
  returning id into v_discount_id;

  if v_coupon.id is not null then
    insert into public.coupon_redemptions (restaurant_id, coupon_id, customer_id, invoice_id, amount_minor)
    values (v_inv.restaurant_id, v_coupon.id, v_inv.customer_id, v_inv.id, v_amount)
    on conflict (coupon_id, invoice_id) do update set amount_minor = excluded.amount_minor;

    update public.coupons set used_count = used_count + 1 where id = v_coupon.id;
  end if;

  perform app.recalculate_invoice(v_inv.id);
  return v_discount_id;
end;
$$;

create or replace function public.approve_invoice_discount(p_discount_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_disc public.invoice_discounts;
  v_inv public.invoices;
begin
  select * into v_disc from public.invoice_discounts where id = p_discount_id for update;
  if v_disc.id is null then
    raise exception 'forbidden';
  end if;
  select * into v_inv from public.invoices where id = v_disc.invoice_id;
  if not app.has_permission(v_inv.restaurant_id, 'billing.approve_discount', v_inv.branch_id) then
    raise exception 'forbidden';
  end if;

  update public.invoice_discounts
     set approved_by = auth.uid(),
         approved_at = now()
   where id = p_discount_id;
end;
$$;

create or replace function public.remove_invoice_discount(p_discount_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_disc public.invoice_discounts;
  v_inv public.invoices;
begin
  select * into v_disc from public.invoice_discounts where id = p_discount_id for update;
  if v_disc.id is null then
    raise exception 'forbidden';
  end if;
  select * into v_inv from public.invoices where id = v_disc.invoice_id for update;
  if not (app.has_permission(v_inv.restaurant_id, 'billing.discount', v_inv.branch_id)
          or app.has_permission(v_inv.restaurant_id, 'billing.manage', v_inv.branch_id)) then
    raise exception 'forbidden';
  end if;
  if v_inv.status <> 'draft' then
    raise exception 'invalid_transition';
  end if;

  if v_disc.coupon_id is not null then
    delete from public.coupon_redemptions where coupon_id = v_disc.coupon_id and invoice_id = v_inv.id;
    update public.coupons set used_count = greatest(0, used_count - 1) where id = v_disc.coupon_id;
  end if;

  delete from public.invoice_discounts where id = p_discount_id;
  perform app.recalculate_invoice(v_inv.id);
end;
$$;

-- -----------------------------------------------------------------------------
-- Issue, split, void invoice
-- -----------------------------------------------------------------------------
create or replace function public.issue_invoice(p_invoice_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inv public.invoices;
  v_number text;
begin
  select * into v_inv from public.invoices where id = p_invoice_id for update;
  if v_inv.id is null or not app.has_permission(v_inv.restaurant_id, 'billing.manage', v_inv.branch_id) then
    raise exception 'forbidden';
  end if;
  if v_inv.status <> 'draft' then
    raise exception 'invalid_transition';
  end if;
  if not exists (select 1 from public.invoice_items where invoice_id = p_invoice_id) then
    raise exception 'nothing_to_bill';
  end if;
  if exists (
    select 1 from public.invoice_discounts
    where invoice_id = p_invoice_id and requires_approval and approved_at is null
  ) then
    raise exception 'unapproved_discount';
  end if;

  perform app.recalculate_invoice(p_invoice_id);
  select * into v_inv from public.invoices where id = p_invoice_id;

  v_number := app.next_invoice_number(v_inv.restaurant_id);

  update public.invoices
     set invoice_number = v_number,
         status = case when total_minor = 0 then 'paid'::public.invoice_status else 'issued'::public.invoice_status end,
         issued_at = now(),
         issued_by = auth.uid()
   where id = p_invoice_id;

  if v_inv.table_session_id is not null then
    perform app.refresh_table_status(v_inv.table_session_id);
    perform app.broadcast_session_event(v_inv.table_session_id, 'bill_updated', jsonb_build_object('invoice_id', p_invoice_id, 'status', 'issued'));
  end if;

  return v_number;
end;
$$;

create or replace function public.void_invoice(p_invoice_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inv public.invoices;
begin
  select * into v_inv from public.invoices where id = p_invoice_id for update;
  if v_inv.id is null or not app.has_permission(v_inv.restaurant_id, 'billing.manage', v_inv.branch_id) then
    raise exception 'forbidden';
  end if;
  if nullif(trim(p_reason), '') is null or length(trim(p_reason)) > 200 then
    raise exception 'reason_required';
  end if;
  if v_inv.status not in ('draft', 'issued') or v_inv.paid_minor > 0 then
    raise exception 'invalid_transition';
  end if;

  if v_inv.status = 'draft' then
    -- Draft has no invoice_number; delete any coupon redemptions and remove draft cleanly,
    -- or keep void if it had an invoice_number. Check constraint requires invoice_number for non-draft.
    delete from public.coupon_redemptions where invoice_id = p_invoice_id;
    delete from public.invoices where id = p_invoice_id;
  else
    update public.invoices
       set status = 'void',
           voided_at = now(),
           voided_by = auth.uid(),
           void_reason = trim(p_reason)
     where id = p_invoice_id;
  end if;

  if v_inv.table_session_id is not null then
    perform app.refresh_table_status(v_inv.table_session_id);
    perform app.broadcast_session_event(v_inv.table_session_id, 'bill_updated', jsonb_build_object('invoice_id', p_invoice_id, 'status', 'void'));
  end if;
end;
$$;

create or replace function public.split_invoice_even(p_invoice_id uuid, p_ways integer)
returns uuid[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inv public.invoices;
  v_group uuid := gen_random_uuid();
  v_ids uuid[] := array[]::uuid[];
  v_new_id uuid;
  v_sub_base bigint;
  v_sub_rem bigint;
  v_disc_base bigint;
  v_disc_rem bigint;
  v_sc_base bigint;
  v_sc_rem bigint;
  v_tax_base bigint;
  v_tax_rem bigint;
  v_tot_base bigint;
  v_tot_rem bigint;
  v_s bigint;
  v_d bigint;
  v_sc bigint;
  v_t bigint;
  v_tot bigint;
  i integer;
begin
  select * into v_inv from public.invoices where id = p_invoice_id for update;
  if v_inv.id is null or not app.has_permission(v_inv.restaurant_id, 'billing.manage', v_inv.branch_id) then
    raise exception 'forbidden';
  end if;
  if v_inv.status <> 'draft' or v_inv.paid_minor > 0 or v_inv.total_minor <= 0 then
    raise exception 'invalid_transition';
  end if;
  if p_ways is null or p_ways < 2 or p_ways > 12 then
    raise exception 'invalid_request';
  end if;

  perform app.recalculate_invoice(p_invoice_id);
  select * into v_inv from public.invoices where id = p_invoice_id;

  v_sub_base := v_inv.subtotal_minor / p_ways; v_sub_rem := v_inv.subtotal_minor % p_ways;
  v_disc_base := v_inv.discount_minor / p_ways; v_disc_rem := v_inv.discount_minor % p_ways;
  v_sc_base := v_inv.service_charge_minor / p_ways; v_sc_rem := v_inv.service_charge_minor % p_ways;
  v_tax_base := v_inv.tax_minor / p_ways; v_tax_rem := v_inv.tax_minor % p_ways;
  v_tot_base := v_inv.total_minor / p_ways; v_tot_rem := v_inv.total_minor % p_ways;

  for i in 1..p_ways loop
    v_s := v_sub_base + case when i <= v_sub_rem then 1 else 0 end;
    v_d := v_disc_base + case when i <= v_disc_rem then 1 else 0 end;
    v_sc := v_sc_base + case when i <= v_sc_rem then 1 else 0 end;
    v_t := v_tax_base + case when i <= v_tax_rem then 1 else 0 end;
    v_tot := v_tot_base + case when i <= v_tot_rem then 1 else 0 end;

    insert into public.invoices (
      restaurant_id, branch_id, table_session_id, customer_id,
      status, split_group_id, bill_to_name, bill_to_tax_id, currency,
      subtotal_minor, discount_minor, service_charge_minor, tax_minor,
      total_minor, prices_include_tax, notes, created_by
    )
    values (
      v_inv.restaurant_id, v_inv.branch_id, v_inv.table_session_id, v_inv.customer_id,
      'draft', v_group,
      coalesce(v_inv.bill_to_name, 'Guest') || ' (' || i || '/' || p_ways || ')',
      v_inv.bill_to_tax_id, v_inv.currency,
      v_s, v_d, v_sc, v_t, v_tot, v_inv.prices_include_tax,
      'Split ' || i || ' of ' || p_ways, auth.uid()
    )
    returning id into v_new_id;

    insert into public.invoice_items (
      restaurant_id, invoice_id, order_item_id, description,
      quantity, unit_price_minor, discount_minor, tax_rate_bps,
      tax_minor, total_minor, tax_snapshot, is_complimentary
    )
    values (
      v_inv.restaurant_id, v_new_id,
      case when i = 1 then (select order_item_id from public.invoice_items where invoice_id = p_invoice_id limit 1) else null end,
      'Split share (' || i || ' of ' || p_ways || ')',
      1, v_tot, 0, 0, v_t, v_tot, '{}'::jsonb, false
    );

    -- For i=1, link remaining order_item_ids as 0-value reference rows so they aren't double-billed.
    if i = 1 then
      insert into public.invoice_items (
        restaurant_id, invoice_id, order_item_id, description,
        quantity, unit_price_minor, discount_minor, tax_rate_bps,
        tax_minor, total_minor, tax_snapshot, is_complimentary
      )
      select
        v_inv.restaurant_id, v_new_id, ii.order_item_id,
        ii.description || ' (included in split)',
        ii.quantity, 0, 0, 0, 0, 0, '{}'::jsonb, true
      from public.invoice_items ii
      where ii.invoice_id = p_invoice_id
        and ii.order_item_id is not null
        and ii.order_item_id <> (select order_item_id from public.invoice_items where invoice_id = p_invoice_id limit 1);
    end if;

    v_ids := array_append(v_ids, v_new_id);
  end loop;

  delete from public.invoices where id = p_invoice_id;
  return v_ids;
end;
$$;

-- -----------------------------------------------------------------------------
-- Payments & Refunds
-- -----------------------------------------------------------------------------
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
    if v_cash_id is not null then
      if not exists (
        select 1 from public.cash_register_sessions
        where id = v_cash_id and branch_id = v_inv.branch_id and status = 'open'
      ) then
        raise exception 'cash_register_closed';
      end if;
    else
      select id into v_cash_id
      from public.cash_register_sessions
      where branch_id = v_inv.branch_id and status = 'open'
      order by opened_at desc
      limit 1;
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
  if p_amount_minor <= 0 or v_inv.paid_minor + p_amount_minor > v_inv.total_minor then
    raise exception 'invalid_request';
  end if;

  select id into v_existing from public.payments where restaurant_id = v_inv.restaurant_id and idempotency_key = p_idempotency_key;
  if v_existing is not null then
    return v_existing;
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

  select * into v_inv from public.invoices where id = v_pay.invoice_id for update;

  insert into public.refunds (
    restaurant_id, payment_id, amount_minor, status, reason,
    idempotency_key, provider_refund_id, approved_by, created_by
  )
  values (
    v_pay.restaurant_id, v_pay.id, p_amount_minor, 'succeeded', trim(p_reason),
    v_idem, p_provider_refund_id, auth.uid(), auth.uid()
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

-- -----------------------------------------------------------------------------
-- Grants: staff RPCs -> authenticated; service-only RPCs -> service_role
-- -----------------------------------------------------------------------------
revoke all on function public.open_cash_register(uuid, text, bigint, text) from public, anon;
revoke all on function public.close_cash_register(uuid, bigint, text) from public, anon;
revoke all on function public.create_session_invoice(uuid, text, text, text) from public, anon;
revoke all on function public.create_order_invoice(uuid, text, text, text) from public, anon;
revoke all on function public.place_pos_order(uuid, jsonb, text, text) from public, anon;
revoke all on function public.apply_invoice_discount(uuid, public.discount_type, integer, text, text) from public, anon;
revoke all on function public.approve_invoice_discount(uuid) from public, anon;
revoke all on function public.remove_invoice_discount(uuid) from public, anon;
revoke all on function public.issue_invoice(uuid) from public, anon;
revoke all on function public.void_invoice(uuid, text) from public, anon;
revoke all on function public.split_invoice_even(uuid, integer) from public, anon;
revoke all on function public.record_manual_payment(uuid, public.payment_method, bigint, bigint, text, uuid, text) from public, anon;
revoke all on function public.create_online_payment_intent(uuid, public.payment_provider, bigint, text, text) from public, anon, authenticated;
revoke all on function public.apply_verified_webhook_payment(public.payment_provider, text, text, jsonb, boolean, text, text, bigint, public.payment_status, text) from public, anon, authenticated;
revoke all on function public.record_refund(uuid, bigint, text, text, text) from public, anon;

grant execute on function public.open_cash_register(uuid, text, bigint, text) to authenticated;
grant execute on function public.close_cash_register(uuid, bigint, text) to authenticated;
grant execute on function public.create_session_invoice(uuid, text, text, text) to authenticated;
grant execute on function public.create_order_invoice(uuid, text, text, text) to authenticated;
grant execute on function public.place_pos_order(uuid, jsonb, text, text) to authenticated;
grant execute on function public.apply_invoice_discount(uuid, public.discount_type, integer, text, text) to authenticated;
grant execute on function public.approve_invoice_discount(uuid) to authenticated;
grant execute on function public.remove_invoice_discount(uuid) to authenticated;
grant execute on function public.issue_invoice(uuid) to authenticated;
grant execute on function public.void_invoice(uuid, text) to authenticated;
grant execute on function public.split_invoice_even(uuid, integer) to authenticated;
grant execute on function public.record_manual_payment(uuid, public.payment_method, bigint, bigint, text, uuid, text) to authenticated;
grant execute on function public.create_online_payment_intent(uuid, public.payment_provider, bigint, text, text) to service_role;
grant execute on function public.apply_verified_webhook_payment(public.payment_provider, text, text, jsonb, boolean, text, text, bigint, public.payment_status, text) to service_role;
grant execute on function public.record_refund(uuid, bigint, text, text, text) to authenticated;
