-- =============================================================================
-- DineOS · Phase 6 · Purchasing, Goods Receipts, Stock Transfers, Loyalty
-- =============================================================================

create or replace function public.create_purchase_order(
  p_branch_id uuid,
  p_supplier_id uuid,
  p_expected_on date default null,
  p_notes text default null,
  p_items jsonb default '[]'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_branch public.branches;
  v_po_id uuid;
  v_po_number text;
  v_line jsonb;
  v_ing public.ingredients;
  v_qty numeric;
  v_cost numeric;
  v_total bigint := 0;
begin
  select * into v_branch from public.branches where id = p_branch_id;
  if v_branch.id is null or not app.has_permission(v_branch.restaurant_id, 'purchasing.manage', v_branch.id) then
    raise exception 'forbidden';
  end if;
  if not exists (select 1 from public.suppliers where id = p_supplier_id and restaurant_id = v_branch.restaurant_id) then
    raise exception 'invalid_request';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'invalid_request';
  end if;

  v_po_number := 'PO-' || to_char(now() at time zone 'UTC', 'YYYYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));

  insert into public.purchase_orders (
    restaurant_id, branch_id, supplier_id, po_number, status, expected_on, notes, created_by, sent_at
  )
  values (
    v_branch.restaurant_id, v_branch.id, p_supplier_id, v_po_number, 'sent', p_expected_on,
    nullif(trim(p_notes), ''), auth.uid(), now()
  )
  returning id into v_po_id;

  for v_line in select value from jsonb_array_elements(p_items)
  loop
    select * into v_ing from public.ingredients
    where id = app.try_uuid(v_line ->> 'ingredient_id') and restaurant_id = v_branch.restaurant_id;
    if v_ing.id is null then
      raise exception 'invalid_request';
    end if;
    v_qty := (v_line ->> 'quantity')::numeric;
    v_cost := coalesce((v_line ->> 'unit_cost_minor')::numeric, v_ing.cost_per_unit_minor, 0);
    if v_qty is null or v_qty <= 0 or v_cost < 0 then
      raise exception 'invalid_request';
    end if;

    insert into public.purchase_order_items (
      restaurant_id, purchase_order_id, ingredient_id, quantity_ordered, unit_cost_minor
    )
    values (
      v_branch.restaurant_id, v_po_id, v_ing.id, v_qty, v_cost
    );

    v_total := v_total + round(v_qty * v_cost)::bigint;
  end loop;

  update public.purchase_orders set total_minor = v_total where id = v_po_id;
  return v_po_id;
end;
$$;

create or replace function public.receive_purchase_order(
  p_po_id uuid,
  p_supplier_invoice_ref text default null,
  p_items jsonb default '[]'::jsonb,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_po public.purchase_orders;
  v_gr_id uuid;
  v_line jsonb;
  v_poi public.purchase_order_items;
  v_qty numeric;
  v_cost numeric;
  v_exp date;
  v_all_received boolean;
begin
  select * into v_po from public.purchase_orders where id = p_po_id for update;
  if v_po.id is null or not (
    app.has_permission(v_po.restaurant_id, 'purchasing.manage', v_po.branch_id)
    or app.has_permission(v_po.restaurant_id, 'inventory.manage', v_po.branch_id)
  ) then
    raise exception 'forbidden';
  end if;
  if v_po.status not in ('sent', 'partially_received') then
    raise exception 'invalid_transition';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'invalid_request';
  end if;

  insert into public.goods_receipts (
    restaurant_id, branch_id, purchase_order_id, supplier_id,
    supplier_invoice_ref, received_by, notes
  )
  values (
    v_po.restaurant_id, v_po.branch_id, v_po.id, v_po.supplier_id,
    nullif(trim(p_supplier_invoice_ref), ''), auth.uid(), nullif(trim(p_notes), '')
  )
  returning id into v_gr_id;

  for v_line in select value from jsonb_array_elements(p_items)
  loop
    select * into v_poi from public.purchase_order_items
    where id = app.try_uuid(v_line ->> 'po_item_id') and purchase_order_id = v_po.id
    for update;
    if v_poi.id is null then
      raise exception 'invalid_request';
    end if;

    v_qty := (v_line ->> 'quantity_received')::numeric;
    v_cost := coalesce((v_line ->> 'unit_cost_minor')::numeric, v_poi.unit_cost_minor, 0);
    v_exp := case when nullif(v_line ->> 'expires_on', '') is not null then (v_line ->> 'expires_on')::date else null end;
    if v_qty is null or v_qty <= 0 then
      raise exception 'invalid_request';
    end if;

    update public.purchase_order_items
       set quantity_received = quantity_received + v_qty
     where id = v_poi.id;

    insert into public.stock_batches (
      restaurant_id, branch_id, ingredient_id, goods_receipt_id,
      quantity_received, quantity_remaining, unit_cost_minor, expires_on
    )
    values (
      v_po.restaurant_id, v_po.branch_id, v_poi.ingredient_id, v_gr_id,
      v_qty, v_qty, v_cost, v_exp
    );

    insert into public.stock_movements (
      restaurant_id, branch_id, ingredient_id, movement_type, quantity,
      unit_cost_minor, reference_type, reference_id, dedupe_key, reason, created_by
    )
    values (
      v_po.restaurant_id, v_po.branch_id, v_poi.ingredient_id, 'purchase_receipt', v_qty,
      v_cost, 'goods_receipt', v_gr_id, 'gr:' || v_gr_id::text || ':' || v_poi.id::text,
      'PO ' || v_po.po_number, auth.uid()
    );
  end loop;

  select bool_and(quantity_received >= quantity_ordered)
    into v_all_received
  from public.purchase_order_items
  where purchase_order_id = v_po.id;

  update public.purchase_orders
     set status = case when coalesce(v_all_received, false) then 'received'::public.purchase_order_status else 'partially_received'::public.purchase_order_status end
   where id = v_po.id;

  return v_gr_id;
end;
$$;

create or replace function public.create_stock_transfer(
  p_from_branch_id uuid,
  p_to_branch_id uuid,
  p_items jsonb,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_from public.branches;
  v_to public.branches;
  v_transfer_id uuid;
  v_line jsonb;
  v_ing_id uuid;
  v_qty numeric;
begin
  select * into v_from from public.branches where id = p_from_branch_id;
  select * into v_to from public.branches where id = p_to_branch_id;
  if v_from.id is null or v_to.id is null or v_from.restaurant_id <> v_to.restaurant_id or v_from.id = v_to.id then
    raise exception 'invalid_request';
  end if;
  if not app.has_permission(v_from.restaurant_id, 'inventory.manage', v_from.id) then
    raise exception 'forbidden';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'invalid_request';
  end if;

  insert into public.stock_transfers (
    restaurant_id, from_branch_id, to_branch_id, status, notes, created_by, dispatched_at
  )
  values (
    v_from.restaurant_id, v_from.id, v_to.id, 'in_transit', nullif(trim(p_notes), ''), auth.uid(), now()
  )
  returning id into v_transfer_id;

  for v_line in select value from jsonb_array_elements(p_items)
  loop
    v_ing_id := app.try_uuid(v_line ->> 'ingredient_id');
    v_qty := (v_line ->> 'quantity')::numeric;
    if v_ing_id is null or v_qty is null or v_qty <= 0 then
      raise exception 'invalid_request';
    end if;

    insert into public.stock_transfer_items (restaurant_id, stock_transfer_id, ingredient_id, quantity)
    values (v_from.restaurant_id, v_transfer_id, v_ing_id, v_qty);

    insert into public.stock_movements (
      restaurant_id, branch_id, ingredient_id, movement_type, quantity,
      reference_type, reference_id, dedupe_key, reason, created_by
    )
    values (
      v_from.restaurant_id, v_from.id, v_ing_id, 'transfer_out', -v_qty,
      'stock_transfer', v_transfer_id, 'txout:' || v_transfer_id::text || ':' || v_ing_id::text,
      'Transfer to ' || v_to.name, auth.uid()
    );
  end loop;

  return v_transfer_id;
end;
$$;

create or replace function public.receive_stock_transfer(p_transfer_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tr public.stock_transfers;
  v_from_name text;
begin
  select * into v_tr from public.stock_transfers where id = p_transfer_id for update;
  if v_tr.id is null or not app.has_permission(v_tr.restaurant_id, 'inventory.manage', v_tr.to_branch_id) then
    raise exception 'forbidden';
  end if;
  if v_tr.status <> 'in_transit' then
    raise exception 'invalid_transition';
  end if;

  select name into v_from_name from public.branches where id = v_tr.from_branch_id;

  update public.stock_transfers
     set status = 'received',
         received_by = auth.uid(),
         received_at = now()
   where id = p_transfer_id;

  insert into public.stock_movements (
    restaurant_id, branch_id, ingredient_id, movement_type, quantity,
    reference_type, reference_id, dedupe_key, reason, created_by
  )
  select
    v_tr.restaurant_id, v_tr.to_branch_id, sti.ingredient_id, 'transfer_in', sti.quantity,
    'stock_transfer', v_tr.id, 'txin:' || v_tr.id::text || ':' || sti.ingredient_id::text,
    'Transfer from ' || coalesce(v_from_name, 'branch'), auth.uid()
  from public.stock_transfer_items sti
  where sti.stock_transfer_id = v_tr.id;
end;
$$;

create or replace function public.adjust_loyalty_points(
  p_customer_id uuid,
  p_kind public.loyalty_kind,
  p_points integer,
  p_note text default null,
  p_invoice_id uuid default null,
  p_dedupe_key text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cust public.customers;
  v_signed integer;
  v_id uuid;
begin
  select * into v_cust from public.customers where id = p_customer_id for update;
  if v_cust.id is null or not app.has_permission(v_cust.restaurant_id, 'customers.manage') then
    raise exception 'forbidden';
  end if;
  if p_points is null or p_points = 0 then
    raise exception 'invalid_request';
  end if;

  if p_kind in ('redeem', 'expire') then
    v_signed := -abs(p_points);
  elsif p_kind = 'earn' then
    v_signed := abs(p_points);
  else
    v_signed := p_points;
  end if;

  if v_cust.loyalty_points + v_signed < 0 then
    raise exception 'insufficient_points';
  end if;

  insert into public.loyalty_transactions (
    restaurant_id, customer_id, kind, points, invoice_id, note, dedupe_key, created_by
  )
  values (
    v_cust.restaurant_id, v_cust.id, p_kind, v_signed, p_invoice_id,
    nullif(trim(p_note), ''), nullif(trim(p_dedupe_key), ''), auth.uid()
  )
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.create_purchase_order(uuid, uuid, date, text, jsonb) from public, anon;
revoke all on function public.receive_purchase_order(uuid, text, jsonb, text) from public, anon;
revoke all on function public.create_stock_transfer(uuid, uuid, jsonb, text) from public, anon;
revoke all on function public.receive_stock_transfer(uuid) from public, anon;
revoke all on function public.adjust_loyalty_points(uuid, public.loyalty_kind, integer, text, uuid, text) from public, anon;

grant execute on function public.create_purchase_order(uuid, uuid, date, text, jsonb) to authenticated;
grant execute on function public.receive_purchase_order(uuid, text, jsonb, text) to authenticated;
grant execute on function public.create_stock_transfer(uuid, uuid, jsonb, text) to authenticated;
grant execute on function public.receive_stock_transfer(uuid) to authenticated;
grant execute on function public.adjust_loyalty_points(uuid, public.loyalty_kind, integer, text, uuid, text) to authenticated;
