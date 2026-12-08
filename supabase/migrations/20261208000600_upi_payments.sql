-- =============================================================================
-- UPI payments without a gateway.
--
-- The restaurant sets its UPI ID. Once a table's bill is issued, the guest page
-- shows the amount due and a button that opens the guest's UPI app with the
-- payee, amount and bill number filled in; POS shows the same request as a QR
-- code. Nothing is marked paid automatically: staff confirm the money arrived
-- and record the payment in POS as before.
-- =============================================================================

alter table public.restaurant_settings
  add column upi_vpa text
    check (upi_vpa is null or upi_vpa ~ '^[A-Za-z0-9._-]{2,64}@[A-Za-z][A-Za-z0-9.-]{1,63}$');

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
