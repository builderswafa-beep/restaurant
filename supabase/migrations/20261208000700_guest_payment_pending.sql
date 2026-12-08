-- =============================================================================
-- Pay-now follow-up.
--
-- After a "pay now" order the guest either says they've paid or closes the
-- payment screen without paying. Both are recorded on the order and staff get a
-- live notification: "payment pending" (go and collect it) or "guest says paid"
-- (check the UPI app / card machine and record it in POS).
--
-- An order counts as paid once every live item is on a paid invoice; until then
-- the guest page keeps a one-line "payment pending" reminder.
-- =============================================================================

alter table public.orders
  add column guest_pay_status text check (guest_pay_status in ('pending', 'claimed')),
  add column guest_pay_reported_at timestamptz;

-- True when every live item of the order is on a paid invoice.
create or replace function app.order_is_paid(p_order uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
           select 1 from public.order_items oi
           join public.invoice_items ii on ii.order_item_id = oi.id
           join public.invoices i on i.id = ii.invoice_id and i.status = 'paid'
           where oi.order_id = p_order)
     and not exists (
           select 1 from public.order_items oi
           where oi.order_id = p_order and oi.status not in ('rejected', 'cancelled')
             and not exists (
               select 1 from public.invoice_items ii
               join public.invoices i on i.id = ii.invoice_id and i.status = 'paid'
               where ii.order_item_id = oi.id))
$$;
revoke all on function app.order_is_paid(uuid) from public, anon, authenticated;

-- Guest reports a pay-now order: p_paid = true ("I've paid"), false (closed without paying).
create or replace function public.guest_report_payment(p_guest_token_hash text, p_order uuid, p_paid boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_guest public.table_session_guests := app.guest_from_token(p_guest_token_hash);
  v_order public.orders;
  v_status text := case when p_paid then 'claimed' else 'pending' end;
  v_method text;
begin
  if v_guest.status <> 'approved' then
    raise exception 'guest_pending';
  end if;

  select * into v_order from public.orders
   where id = p_order and guest_id = v_guest.id and table_session_id = v_guest.session_id
   for update;
  if v_order.id is null or v_order.guest_pay_timing is distinct from 'now'
     or v_order.status in ('rejected', 'cancelled') then
    raise exception 'payment_report_unavailable';
  end if;

  -- Already settled, or nothing changed: no new alert.
  if app.order_is_paid(v_order.id) or v_order.guest_pay_status is not distinct from v_status
     or (v_order.guest_pay_status = 'claimed' and not p_paid) then
    return jsonb_build_object('status', coalesce(v_order.guest_pay_status, v_status), 'notified', false);
  end if;

  update public.orders
     set guest_pay_status = v_status, guest_pay_reported_at = now()
   where id = v_order.id;

  v_method := case v_order.guest_pay_method::text when 'upi' then 'UPI' else initcap(v_order.guest_pay_method::text) end;
  perform app.notify(
    v_order.restaurant_id, v_order.branch_id, 'service.handle',
    case when p_paid then 'payment.claimed' else 'payment.pending' end,
    coalesce(app.table_label(v_order.table_id), 'A table') || ': ' ||
      case when p_paid then 'guest says paid ' else 'payment pending ' end ||
      app.money_label(v_order.total_minor, v_order.currency) || ' · ' || v_method,
    case when p_paid
      then 'Order #' || v_order.order_number || '. Check the payment arrived, then record it in POS.'
      else 'Order #' || v_order.order_number || '. The guest chose to pay now but closed the payment screen without paying. Collect it at the table.'
    end,
    'order', v_order.id,
    jsonb_build_object('order_number', v_order.order_number, 'table_id', v_order.table_id,
                       'amount_minor', v_order.total_minor, 'method', v_order.guest_pay_method));

  return jsonb_build_object('status', v_status, 'notified', true);
end;
$$;
revoke all on function public.guest_report_payment(text, uuid, boolean) from public, anon, authenticated;
grant execute on function public.guest_report_payment(text, uuid, boolean) to service_role;

-- guest_session_state: per-order pay status and whether it's paid.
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
    -- Issued bills still to pay (split bills are summed) and, for INR, the UPI ID to pay them to.
    'bill', (
      select jsonb_build_object(
        'due_minor', sum(i.total_minor - i.paid_minor),
        'currency', min(i.currency),
        'numbers', jsonb_agg(i.invoice_number order by i.issued_at)
      )
      from public.invoices i
      where i.table_session_id = v_guest.session_id and i.status in ('issued', 'partially_paid') and i.total_minor > i.paid_minor
      having count(*) > 0
    ),
    'upi', (
      select jsonb_build_object('vpa', st.upi_vpa, 'payee', r.name)
      from public.restaurant_settings st join public.restaurants r on r.id = st.restaurant_id
      where st.restaurant_id = v_guest.restaurant_id and st.upi_vpa is not null and r.currency = 'INR'
    ),
    'orders', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o.id, 'number', o.order_number, 'status', o.status, 'placed_at', o.placed_at,
        'estimated_ready_at', o.estimated_ready_at, 'subtotal_minor', o.subtotal_minor, 'tax_minor', o.tax_minor,
        'service_charge_minor', o.service_charge_minor, 'total_minor', o.total_minor, 'prices_include_tax', o.prices_include_tax,
        'rejection_reason', o.rejection_reason, 'mine', o.guest_id = v_guest.id,
        'pay_timing', o.guest_pay_timing, 'pay_method', o.guest_pay_method,
        'pay_status', o.guest_pay_status, 'paid', app.order_is_paid(o.id),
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
