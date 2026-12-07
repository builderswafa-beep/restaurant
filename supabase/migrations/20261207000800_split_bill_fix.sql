-- =============================================================================
-- DineOS · Split bill fix
--
-- split_invoice_even stored each share's line at the share's final amount (tax and
-- service charge already included) and kept the whole bill's pre-discount subtotal and
-- discount on the share. Issuing or discounting a share re-prices it, which added tax
-- and service charge a second time (a 115.00 share became 131.50), and a coupon on a
-- share was worked out from the stale pre-discount subtotal.
--
-- Each share's line is now its discounted amount before tax and service charge, with
-- its share of the tax on the line, so re-pricing keeps the share's total.
-- =============================================================================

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
  v_net bigint;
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
    -- The share's line is its discounted amount before tax and service charge; tax rides on
    -- the line, and recalculate_invoice adds the service charge, so re-pricing the share
    -- (issuing it, discounting it) gives the same total instead of adding them again.
    v_net := greatest(0, v_s - v_d);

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
      v_net, 0, v_sc, v_t, v_tot, v_inv.prices_include_tax,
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
      1, v_net, 0, case when v_net > 0 then (v_t * 10000 / v_net)::integer else 0 end, v_t, v_net, '{}'::jsonb, false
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

    perform app.recalculate_invoice(v_new_id);
    v_ids := array_append(v_ids, v_new_id);
  end loop;

  delete from public.invoices where id = p_invoice_id;
  return v_ids;
end;
$$;
