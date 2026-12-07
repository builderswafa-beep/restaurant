-- =============================================================================
-- DineOS · Billing fixes found by tests/db/billing-rules.test.ts
--   * apply_invoice_discount: staff discounts are checked against the 20% approval
--     limit in total, so stacking small discounts no longer skips approval;
--     a coupon can be applied to a bill only once; coupons.per_customer_limit
--     is enforced.
--   * void_invoice: voiding a bill releases its coupon uses.
-- =============================================================================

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
  v_staff_total bigint := 0;
  v_customer_uses integer := 0;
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
    -- One use of a coupon per bill.
    if exists (select 1 from public.invoice_discounts where invoice_id = v_inv.id and coupon_id = v_coupon.id) then
      raise exception 'coupon_already_applied';
    end if;
    -- Per-customer limit counts this customer's other, non-void bills.
    if v_coupon.per_customer_limit is not null and v_inv.customer_id is not null then
      select count(*) into v_customer_uses
      from public.coupon_redemptions r
      join public.invoices i on i.id = r.invoice_id
      where r.coupon_id = v_coupon.id
        and r.customer_id = v_inv.customer_id
        and r.invoice_id <> v_inv.id
        and i.status <> 'void';
      if v_customer_uses >= v_coupon.per_customer_limit then
        raise exception 'coupon_limit_reached';
      end if;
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

  -- Staff discounts above 20% of the subtotal in total (not per discount, so they can't be
  -- stacked to stay under the limit) need billing.approve_discount. Valid coupons don't.
  v_can_approve := app.has_permission(v_inv.restaurant_id, 'billing.approve_discount', v_inv.branch_id);
  if v_coupon.id is null and v_inv.subtotal_minor > 0 and not v_can_approve then
    select coalesce(sum(amount_minor), 0) into v_staff_total
    from public.invoice_discounts
    where invoice_id = v_inv.id and coupon_id is null;
    if ((v_staff_total + v_amount) * 10000 / v_inv.subtotal_minor) > 2000 then
      v_requires_approval := true;
    end if;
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

  -- A voided bill never happened: give its coupon uses back.
  update public.coupons c
     set used_count = greatest(0, c.used_count - r.uses)
    from (select coupon_id, count(*) as uses from public.coupon_redemptions where invoice_id = p_invoice_id group by coupon_id) r
   where c.id = r.coupon_id;
  delete from public.coupon_redemptions where invoice_id = p_invoice_id;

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
