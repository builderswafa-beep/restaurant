-- =============================================================================
-- DineOS · Loyalty: earn on payment, redeem on a bill
--
-- Until now restaurant_settings.loyalty_config was display-only and points could
-- only be changed by hand. This migration:
--   * update_loyalty_config: owners/managers (settings.manage) turn the program on
--     and set the earn rate, the value of a point and the minimum to redeem.
--   * set_invoice_customer: link a customer to a bill (or unlink).
--   * Earning: when a bill with a customer becomes paid, the customer earns
--     floor(total × points_per_100_minor / 100) points, once per bill. Refunds take
--     back the same share of those points (never below a zero balance).
--   * redeem_loyalty_points: spend points on a draft bill as a fixed discount worth
--     points × redeem_value_minor. Removing that discount, voiding the bill or
--     refunding it in full gives the points back. Points discounts don't count
--     towards the 20% staff-discount approval limit.
-- Config keys: enabled (bool), points_per_100_minor (points per 100 minor units,
-- up to 2 decimals), redeem_value_minor (minor units per point), min_redeem_points.
-- =============================================================================

alter table public.invoice_discounts
  add column loyalty_points integer check (loyalty_points > 0);

-- One points redemption per bill.
create unique index invoice_discounts_loyalty_key
  on public.invoice_discounts (invoice_id) where loyalty_points is not null;

create index loyalty_transactions_invoice_idx on public.loyalty_transactions (invoice_id) where invoice_id is not null;

-- Config with defaults filled in.
create or replace function app.loyalty_config(p_restaurant_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select '{"enabled":false,"points_per_100_minor":1,"redeem_value_minor":100,"min_redeem_points":0}'::jsonb
         || coalesce((select loyalty_config from public.restaurant_settings where restaurant_id = p_restaurant_id), '{}'::jsonb);
$$;

create or replace function public.update_loyalty_config(
  p_restaurant_id uuid,
  p_enabled boolean,
  p_points_per_100_minor numeric,
  p_redeem_value_minor integer,
  p_min_redeem_points integer default 0
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not app.has_permission(p_restaurant_id, 'settings.manage') then
    raise exception 'forbidden';
  end if;
  if p_enabled is null
     or p_points_per_100_minor is null or p_points_per_100_minor <= 0 or p_points_per_100_minor > 100
     or p_points_per_100_minor <> round(p_points_per_100_minor, 2)
     or p_redeem_value_minor is null or p_redeem_value_minor < 1 or p_redeem_value_minor > 100000
     or p_min_redeem_points is null or p_min_redeem_points < 0 or p_min_redeem_points > 1000000 then
    raise exception 'invalid_request';
  end if;

  update public.restaurant_settings
     set loyalty_config = jsonb_build_object(
           'enabled', p_enabled,
           'points_per_100_minor', p_points_per_100_minor,
           'redeem_value_minor', p_redeem_value_minor,
           'min_redeem_points', p_min_redeem_points)
   where restaurant_id = p_restaurant_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- Link a customer to a bill
-- -----------------------------------------------------------------------------
create or replace function public.set_invoice_customer(p_invoice_id uuid, p_customer_id uuid)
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
  if v_inv.status not in ('draft', 'issued', 'partially_paid') then
    raise exception 'invalid_transition';
  end if;
  if p_customer_id is not null and not exists (
    select 1 from public.customers where id = p_customer_id and restaurant_id = v_inv.restaurant_id
  ) then
    raise exception 'invalid_request';
  end if;
  if v_inv.customer_id is distinct from p_customer_id and exists (
    select 1 from public.invoice_discounts where invoice_id = p_invoice_id and loyalty_points is not null
  ) then
    raise exception 'loyalty_applied';
  end if;

  update public.invoices set customer_id = p_customer_id where id = p_invoice_id;
  update public.coupon_redemptions set customer_id = p_customer_id where invoice_id = p_invoice_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- Give back points spent on a bill (removed discount, void, full refund).
-- Idempotent per discount through the ledger's dedupe_key.
-- -----------------------------------------------------------------------------
create or replace function app.return_redeemed_points(p_invoice_id uuid, p_discount_id uuid, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.loyalty_transactions (restaurant_id, customer_id, kind, points, invoice_id, note, dedupe_key, created_by)
  select t.restaurant_id, t.customer_id, 'adjust', -t.points, p_invoice_id, p_note,
         'redeem-return:' || d.id, auth.uid()
  from public.invoice_discounts d
  join public.loyalty_transactions t on t.dedupe_key = 'redeem:' || d.id
  where d.invoice_id = p_invoice_id
    and d.loyalty_points is not null
    and (p_discount_id is null or d.id = p_discount_id)
  on conflict (dedupe_key) do nothing;
end;
$$;

-- -----------------------------------------------------------------------------
-- Redeem points on a draft bill
-- -----------------------------------------------------------------------------
create or replace function public.redeem_loyalty_points(p_invoice_id uuid, p_points integer)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inv public.invoices;
  v_cfg jsonb;
  v_balance integer;
  v_value bigint;
  v_amount bigint;
  v_remaining bigint;
  v_discount_id uuid;
begin
  select * into v_inv from public.invoices where id = p_invoice_id for update;
  if v_inv.id is null or not (
    app.has_permission(v_inv.restaurant_id, 'billing.discount', v_inv.branch_id)
    or app.has_permission(v_inv.restaurant_id, 'billing.manage', v_inv.branch_id)) then
    raise exception 'forbidden';
  end if;
  if v_inv.status <> 'draft' then
    raise exception 'invalid_transition';
  end if;
  if v_inv.customer_id is null then
    raise exception 'customer_not_linked';
  end if;

  v_cfg := app.loyalty_config(v_inv.restaurant_id);
  if not coalesce((v_cfg->>'enabled')::boolean, false) then
    raise exception 'loyalty_disabled';
  end if;
  if p_points is null or p_points <= 0 then
    raise exception 'invalid_request';
  end if;
  if p_points < coalesce((v_cfg->>'min_redeem_points')::integer, 0) then
    raise exception 'loyalty_min_points';
  end if;
  if exists (select 1 from public.invoice_discounts where invoice_id = p_invoice_id and loyalty_points is not null) then
    raise exception 'loyalty_already_applied';
  end if;

  select loyalty_points into v_balance
  from public.customers
  where id = v_inv.customer_id and restaurant_id = v_inv.restaurant_id
  for update;
  if coalesce(v_balance, 0) < p_points then
    raise exception 'insufficient_points';
  end if;

  perform app.recalculate_invoice(p_invoice_id);
  select * into v_inv from public.invoices where id = p_invoice_id;

  v_value := greatest(1, coalesce((v_cfg->>'redeem_value_minor')::bigint, 100));
  v_amount := p_points::bigint * v_value;
  v_remaining := greatest(0, v_inv.subtotal_minor - v_inv.discount_minor);
  -- Never take more points than the bill can use.
  if v_amount > v_remaining then
    raise exception 'loyalty_exceeds_bill';
  end if;

  insert into public.invoice_discounts (
    restaurant_id, invoice_id, discount_type, value, amount_minor, reason,
    requires_approval, approved_by, approved_at, created_by, loyalty_points
  )
  values (
    v_inv.restaurant_id, v_inv.id, 'fixed', v_amount, v_amount,
    'Loyalty points (' || p_points || ')',
    false, auth.uid(), now(), auth.uid(), p_points
  )
  returning id into v_discount_id;

  insert into public.loyalty_transactions (restaurant_id, customer_id, kind, points, invoice_id, note, dedupe_key, created_by)
  values (v_inv.restaurant_id, v_inv.customer_id, 'redeem', -p_points, v_inv.id, 'Redeemed on a bill', 'redeem:' || v_discount_id, auth.uid());

  perform app.recalculate_invoice(v_inv.id);
  return v_discount_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- Earn on payment; take back on refund
-- -----------------------------------------------------------------------------
create or replace function app.invoice_loyalty_sync()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cfg jsonb;
  v_points integer;
  v_earned integer;
  v_reversed integer;
  v_target integer;
  v_balance integer;
  v_take integer;
  v_customer uuid;
begin
  -- Earn once, when the bill first becomes paid with a customer linked.
  if new.status = 'paid' and old.status is distinct from 'paid' and new.customer_id is not null then
    v_cfg := app.loyalty_config(new.restaurant_id);
    if coalesce((v_cfg->>'enabled')::boolean, false) then
      v_points := floor(new.total_minor * coalesce((v_cfg->>'points_per_100_minor')::numeric, 0) / 100)::integer;
      if v_points > 0 then
        insert into public.loyalty_transactions (restaurant_id, customer_id, kind, points, invoice_id, note, dedupe_key, created_by)
        values (new.restaurant_id, new.customer_id, 'earn', v_points, new.id,
                'Bill ' || coalesce(new.invoice_number, ''), 'earn:' || new.id, auth.uid())
        on conflict (dedupe_key) do nothing;
      end if;
    end if;
  end if;

  -- Refunds take back the same share of the points this bill earned.
  if new.refunded_minor > old.refunded_minor and new.paid_minor > 0 then
    select t.points, t.customer_id into v_earned, v_customer
    from public.loyalty_transactions t
    where t.dedupe_key = 'earn:' || new.id;
    if v_earned is not null then
      select coalesce(-sum(points), 0) into v_reversed
      from public.loyalty_transactions
      where invoice_id = new.id and dedupe_key like 'earn-reversal:' || new.id || ':%';
      v_target := floor(v_earned::numeric * least(new.refunded_minor, new.paid_minor) / new.paid_minor)::integer;
      select loyalty_points into v_balance from public.customers where id = v_customer for update;
      v_take := least(v_target - v_reversed, coalesce(v_balance, 0));
      if v_take > 0 then
        insert into public.loyalty_transactions (restaurant_id, customer_id, kind, points, invoice_id, note, dedupe_key, created_by)
        values (new.restaurant_id, v_customer, 'adjust', -v_take, new.id, 'Refund on a bill',
                'earn-reversal:' || new.id || ':' || new.refunded_minor, auth.uid())
        on conflict (dedupe_key) do nothing;
      end if;
    end if;
  end if;

  -- A fully refunded bill gives back the points spent on it.
  if new.status = 'refunded' and old.status is distinct from 'refunded' then
    perform app.return_redeemed_points(new.id, null, 'Bill refunded');
  end if;

  return null;
end;
$$;

create trigger invoices_loyalty_sync
  after update of status, refunded_minor on public.invoices
  for each row
  when (old.status is distinct from new.status or old.refunded_minor is distinct from new.refunded_minor)
  execute function app.invoice_loyalty_sync();

-- -----------------------------------------------------------------------------
-- Removing a points discount gives the points back
-- -----------------------------------------------------------------------------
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
  if v_disc.loyalty_points is not null then
    perform app.return_redeemed_points(v_inv.id, v_disc.id, 'Points discount removed');
  end if;

  delete from public.invoice_discounts where id = p_discount_id;
  perform app.recalculate_invoice(v_inv.id);
end;
$$;

-- -----------------------------------------------------------------------------
-- Voiding a bill gives back its coupon uses (0600) and its points
-- -----------------------------------------------------------------------------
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

  -- A voided bill never happened: give its coupon uses and points back.
  update public.coupons c
     set used_count = greatest(0, c.used_count - r.uses)
    from (select coupon_id, count(*) as uses from public.coupon_redemptions where invoice_id = p_invoice_id group by coupon_id) r
   where c.id = r.coupon_id;
  delete from public.coupon_redemptions where invoice_id = p_invoice_id;
  perform app.return_redeemed_points(p_invoice_id, null, 'Bill voided');

  if v_inv.status = 'draft' then
    -- A draft has no invoice number, so it is removed instead of kept as void.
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

-- -----------------------------------------------------------------------------
-- Points discounts don't count towards the staff-discount approval limit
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
    where invoice_id = v_inv.id and coupon_id is null and loyalty_points is null;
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



revoke all on function public.update_loyalty_config(uuid, boolean, numeric, integer, integer) from public, anon;
revoke all on function public.set_invoice_customer(uuid, uuid) from public, anon;
revoke all on function public.redeem_loyalty_points(uuid, integer) from public, anon;
revoke all on function app.return_redeemed_points(uuid, uuid, text) from public, anon, authenticated;
revoke all on function app.invoice_loyalty_sync() from public, anon, authenticated;
revoke all on function app.loyalty_config(uuid) from public, anon, authenticated;
grant execute on function public.update_loyalty_config(uuid, boolean, numeric, integer, integer) to authenticated;
grant execute on function public.set_invoice_customer(uuid, uuid) to authenticated;
grant execute on function public.redeem_loyalty_points(uuid, integer) to authenticated;
