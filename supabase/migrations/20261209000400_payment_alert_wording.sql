-- Payment alerts said "Online payment received ... via Manual." for cash, card and
-- UPI payments that staff record in POS. Staff-recorded payments now read
-- "Payment recorded · INR 500.00 · Cash"; gateway payments keep "Online payment received".
create or replace function app.payments_notify() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_invoice text;
  v_manual boolean := new.provider is null or new.provider = 'manual';
  v_method text := case new.method::text when 'upi' then 'UPI' else initcap(new.method::text) end;
begin
  if new.status <> 'succeeded' or (tg_op = 'UPDATE' and old.status = 'succeeded') then
    return null;
  end if;
  select invoice_number into v_invoice from public.invoices where id = new.invoice_id;
  perform app.notify(
    new.restaurant_id, new.branch_id, 'billing.view', 'payment.received',
    case when v_manual then 'Payment recorded · ' else 'Online payment received · ' end
      || app.money_label(new.amount_minor + coalesce(new.tip_minor, 0), new.currency)
      || case when v_manual then ' · ' || v_method else '' end,
    coalesce('Invoice ' || v_invoice, 'Invoice')
      || case when v_manual then '.' else ' via ' || initcap(new.provider::text) || '.' end,
    'invoice', new.invoice_id,
    jsonb_build_object('payment_id', new.id, 'amount_minor', new.amount_minor, 'method', new.method));
  return null;
end;
$$;
