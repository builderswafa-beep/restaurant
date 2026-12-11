-- =============================================================================
-- Add to a bill from the cashier screen
--
-- A customer can order more at the counter after their bill was prepared. The
-- cashier adds menu items (a normal order, so the kitchen gets a ticket) and/or
-- an extra charge with a typed amount.
--
--   * Draft bill (not split): the additions go onto that same bill.
--   * Issued, part-paid or split bill: a numbered bill is never changed, so the
--     additions go onto a new draft bill for the same table or customer.
--
-- Prices for menu items come from the menu on the server (place_staff_order /
-- place_pos_order); only the extra charge amount is typed by the cashier.
-- =============================================================================

create or replace function public.add_to_invoice(
  p_invoice_id uuid,
  p_items jsonb,
  p_charges jsonb,
  p_idempotency_key text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inv public.invoices;
  v_session public.table_sessions;
  v_target uuid;
  v_order_id uuid;
  v_has_items boolean;
  v_has_charges boolean;
  v_charge jsonb;
  v_desc text;
  v_amount bigint;
  v_n integer := 0;
begin
  select * into v_inv from public.invoices where id = p_invoice_id for update;
  if v_inv.id is null or not app.has_permission(v_inv.restaurant_id, 'billing.manage', v_inv.branch_id) then
    raise exception 'forbidden';
  end if;
  if v_inv.status not in ('draft', 'issued', 'partially_paid') then
    raise exception 'invalid_transition';
  end if;

  v_has_items := jsonb_typeof(p_items) = 'array' and jsonb_array_length(p_items) > 0;
  v_has_charges := jsonb_typeof(p_charges) = 'array' and jsonb_array_length(p_charges) > 0;
  if not v_has_items and not v_has_charges then
    raise exception 'invalid_request' using detail = 'nothing_to_add';
  end if;
  if v_has_items and not app.has_permission(v_inv.restaurant_id, 'orders.manage', v_inv.branch_id) then
    raise exception 'forbidden';
  end if;
  if v_has_charges and jsonb_array_length(p_charges) > 10 then
    raise exception 'invalid_request' using detail = 'charges';
  end if;

  if v_inv.table_session_id is not null then
    select * into v_session from public.table_sessions where id = v_inv.table_session_id;
  end if;

  -- Menu items: a real order, so stock, kitchen tickets and prices follow the usual rules.
  if v_has_items then
    if v_inv.table_session_id is not null then
      v_order_id := app.try_uuid(public.place_staff_order(v_inv.table_session_id, p_idempotency_key, p_items) ->> 'order_id');
    else
      v_order_id := public.place_pos_order(v_inv.branch_id, p_items, p_idempotency_key, null);
    end if;
    -- A repeated request returns the same order: its items are already on a bill.
    if exists (
      select 1 from public.invoice_items ii
      join public.invoices i on i.id = ii.invoice_id
      join public.order_items oi on oi.id = ii.order_item_id
      where oi.order_id = v_order_id and i.status not in ('void', 'refunded')
    ) then
      select ii.invoice_id into v_target
      from public.invoice_items ii
      join public.invoices i on i.id = ii.invoice_id
      join public.order_items oi on oi.id = ii.order_item_id
      where oi.order_id = v_order_id and i.status not in ('void', 'refunded')
      limit 1;
      return v_target;
    end if;
  end if;

  if v_inv.status = 'draft' and v_inv.split_group_id is null then
    v_target := v_inv.id;
  else
    insert into public.invoices (
      restaurant_id, branch_id, table_session_id, customer_id,
      bill_to_name, bill_to_tax_id, currency, prices_include_tax, notes, created_by
    )
    values (
      v_inv.restaurant_id, v_inv.branch_id, v_inv.table_session_id, v_inv.customer_id,
      v_inv.bill_to_name, v_inv.bill_to_tax_id, v_inv.currency, v_inv.prices_include_tax,
      'Added after bill ' || coalesce(v_inv.invoice_number, 'draft'), auth.uid()
    )
    returning id into v_target;
  end if;

  if v_order_id is not null then
    insert into public.invoice_items (
      restaurant_id, invoice_id, order_item_id, description,
      quantity, unit_price_minor, discount_minor,
      tax_rate_bps, tax_minor, total_minor, tax_snapshot, is_complimentary
    )
    select
      v_inv.restaurant_id, v_target, oi.id,
      case
        when oi.variant_name_snapshot is not null and oi.variant_name_snapshot <> ''
          then oi.name_snapshot || ' (' || oi.variant_name_snapshot || ')'
        else oi.name_snapshot
      end,
      oi.quantity, oi.unit_price_minor + oi.addons_unit_minor, oi.discount_minor,
      oi.tax_rate_bps, oi.tax_minor, oi.line_total_minor, oi.tax_snapshot, oi.is_complimentary
    from public.order_items oi
    where oi.order_id = v_order_id and oi.status not in ('rejected', 'cancelled')
    order by oi.created_at, oi.id;
  end if;

  -- Extra charges typed by the cashier (no tax added).
  if v_has_charges then
    for v_charge in select value from jsonb_array_elements(p_charges)
    loop
      v_n := v_n + 1;
      v_desc := nullif(trim(left(v_charge ->> 'description', 120)), '');
      v_amount := case when jsonb_typeof(v_charge -> 'amount_minor') = 'number'
                       and (v_charge ->> 'amount_minor')::numeric = trunc((v_charge ->> 'amount_minor')::numeric)
                       then (v_charge ->> 'amount_minor')::numeric end;
      if v_desc is null or v_amount is null or v_amount < 1 or v_amount > 100000000 then
        raise exception 'invalid_request' using detail = 'charge ' || v_n;
      end if;
      insert into public.invoice_items (
        restaurant_id, invoice_id, order_item_id, description,
        quantity, unit_price_minor, total_minor
      ) values (
        v_inv.restaurant_id, v_target, null, v_desc, 1, v_amount, v_amount
      );
    end loop;
  end if;

  perform app.recalculate_invoice(v_target);

  if v_inv.table_session_id is not null then
    perform app.refresh_table_status(v_inv.table_session_id);
    perform app.broadcast_session_event(v_inv.table_session_id, 'bill_updated',
      jsonb_build_object('invoice_id', v_target, 'status', 'draft'));
  end if;

  return v_target;
end;
$$;

revoke all on function public.add_to_invoice(uuid, jsonb, jsonb, text) from public, anon;
grant execute on function public.add_to_invoice(uuid, jsonb, jsonb, text) to authenticated;
