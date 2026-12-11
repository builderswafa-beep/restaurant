-- =============================================================================
-- DineOS · Guest customer accounts, welcome wallet credit and offers
--
--   * Guests sign in with their phone (Supabase phone OTP). claim_customer_account
--     links that verified phone to the restaurant's customer record (an existing
--     one with the same number, or a new one), links the visit they just paid for,
--     and starts loyalty from that bill.
--   * Welcome credit: one per customer per restaurant (also one per phone number,
--     so deleting and re-creating a customer can't earn it twice). Granted once the
--     customer has a paid bill. The owner sets amount, minimum bill and expiry
--     (restaurant_settings.welcome_credit_config). A cashier applies it on a later
--     visit's draft bill as a fixed discount; never on the bill or table visit it
--     was earned on. Removing that discount, voiding or fully refunding the bill
--     gives the credit back. Every grant/apply/release is kept in
--     customer_wallet_events (append-only).
--   * Offers: staff with customers.manage send an offer (optionally with one of
--     their coupons) to every registered customer; customers see it on their page.
--   * customer_account: everything the signed-in customer may see about
--     themselves at one restaurant, in one call.
-- =============================================================================

alter table public.restaurant_settings
  add column welcome_credit_config jsonb not null default '{}'::jsonb;

create or replace function app.welcome_credit_config(p_restaurant_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select '{"enabled":true,"amount_minor":10000,"min_bill_minor":0,"expiry_days":90}'::jsonb
         || coalesce((select welcome_credit_config from public.restaurant_settings where restaurant_id = p_restaurant_id), '{}'::jsonb);
$$;

create or replace function public.update_welcome_credit_config(
  p_restaurant_id uuid,
  p_enabled boolean,
  p_amount_minor integer,
  p_min_bill_minor integer,
  p_expiry_days integer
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
     or p_amount_minor is null or p_amount_minor < 100 or p_amount_minor > 10000000
     or p_min_bill_minor is null or p_min_bill_minor < 0 or p_min_bill_minor > 100000000
     or (p_expiry_days is not null and (p_expiry_days < 1 or p_expiry_days > 3650)) then
    raise exception 'invalid_request';
  end if;

  update public.restaurant_settings
     set welcome_credit_config = jsonb_build_object(
           'enabled', p_enabled,
           'amount_minor', p_amount_minor,
           'min_bill_minor', p_min_bill_minor,
           'expiry_days', p_expiry_days)
   where restaurant_id = p_restaurant_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- Wallet credits and their audit trail
-- -----------------------------------------------------------------------------
create table public.customer_wallet_credits (
  id                    uuid primary key default gen_random_uuid(),
  restaurant_id         uuid not null references public.restaurants (id) on delete cascade,
  customer_id           uuid,
  kind                  text not null default 'welcome' check (kind in ('welcome')),
  -- Digits of the verified phone that claimed it: one welcome credit per number.
  claimed_phone         text not null check (claimed_phone ~ '^[0-9]{6,15}$'),
  amount_minor          bigint not null check (amount_minor > 0),
  min_bill_minor        bigint not null default 0 check (min_bill_minor >= 0),
  expires_at            timestamptz,
  earned_invoice_id     uuid,
  earned_session_id     uuid,
  redeemed_invoice_id   uuid,
  redeemed_discount_id  uuid,
  redeemed_amount_minor bigint check (redeemed_amount_minor > 0),
  redeemed_at           timestamptz,
  created_at            timestamptz not null default now(),
  unique (id, restaurant_id),
  foreign key (customer_id, restaurant_id) references public.customers (id, restaurant_id) on delete set null (customer_id),
  check ((redeemed_discount_id is null) = (redeemed_at is null))
);
create unique index customer_wallet_credits_welcome_customer_key
  on public.customer_wallet_credits (restaurant_id, customer_id) where kind = 'welcome';
create unique index customer_wallet_credits_welcome_phone_key
  on public.customer_wallet_credits (restaurant_id, claimed_phone) where kind = 'welcome';
create index customer_wallet_credits_customer_idx on public.customer_wallet_credits (customer_id);

create table public.customer_wallet_events (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  credit_id     uuid not null references public.customer_wallet_credits (id) on delete cascade,
  customer_id   uuid,
  kind          text not null check (kind in ('granted', 'applied', 'released')),
  amount_minor  bigint not null check (amount_minor >= 0),
  invoice_id    uuid,
  note          text,
  created_by    uuid references auth.users (id),
  created_at    timestamptz not null default now()
);
create index customer_wallet_events_credit_idx on public.customer_wallet_events (credit_id, created_at);
create index customer_wallet_events_restaurant_idx on public.customer_wallet_events (restaurant_id, created_at desc);
create trigger customer_wallet_events_immutable before update or delete on public.customer_wallet_events
  for each row execute function app.prevent_mutation();

alter table public.invoice_discounts
  add column wallet_credit_id uuid references public.customer_wallet_credits (id);
-- One wallet credit per bill.
create unique index invoice_discounts_wallet_key
  on public.invoice_discounts (invoice_id) where wallet_credit_id is not null;

alter table public.customer_wallet_credits enable row level security;
alter table public.customer_wallet_events enable row level security;
-- Cashiers see a linked customer's credits; writes only through the functions below.
select app.define_tenant_policies('customer_wallet_credits', 'billing.view', null, null);
select app.define_tenant_policies('customer_wallet_events', 'customers.view', null, null);

-- -----------------------------------------------------------------------------
-- Offers sent to registered customers
-- -----------------------------------------------------------------------------
create table public.customer_offers (
  id               uuid primary key default gen_random_uuid(),
  restaurant_id    uuid not null references public.restaurants (id) on delete cascade,
  title            text not null check (length(trim(title)) between 3 and 80),
  body             text not null check (length(trim(body)) between 1 and 600),
  coupon_id        uuid,
  valid_until      timestamptz,
  recipients_count integer not null default 0 check (recipients_count >= 0),
  created_by       uuid references auth.users (id),
  created_at       timestamptz not null default now(),
  unique (id, restaurant_id),
  foreign key (coupon_id, restaurant_id) references public.coupons (id, restaurant_id) on delete set null (coupon_id)
);
create index customer_offers_restaurant_idx on public.customer_offers (restaurant_id, created_at desc);

create table public.customer_offer_recipients (
  offer_id      uuid not null,
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  customer_id   uuid not null,
  created_at    timestamptz not null default now(),
  primary key (offer_id, customer_id),
  foreign key (offer_id, restaurant_id) references public.customer_offers (id, restaurant_id) on delete cascade,
  foreign key (customer_id, restaurant_id) references public.customers (id, restaurant_id) on delete cascade
);
create index customer_offer_recipients_customer_idx on public.customer_offer_recipients (customer_id, created_at desc);

alter table public.customer_offers enable row level security;
alter table public.customer_offer_recipients enable row level security;
select app.define_tenant_policies('customer_offers', 'customers.view', null, null);
select app.define_tenant_policies('customer_offer_recipients', 'customers.view', null, null);

create or replace function public.send_customer_offer(
  p_restaurant_id uuid,
  p_title text,
  p_body text,
  p_coupon_id uuid default null,
  p_valid_until timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_offer uuid;
  v_count integer;
begin
  if not app.has_permission(p_restaurant_id, 'customers.manage') then
    raise exception 'forbidden';
  end if;
  if p_title is null or length(trim(p_title)) not between 3 and 80
     or p_body is null or length(trim(p_body)) not between 1 and 600
     or (p_valid_until is not null and p_valid_until <= now()) then
    raise exception 'invalid_request';
  end if;
  if p_coupon_id is not null and not exists (
    select 1 from public.coupons
    where id = p_coupon_id and restaurant_id = p_restaurant_id and is_active
      and (ends_at is null or ends_at > now())
  ) then
    raise exception 'coupon_invalid';
  end if;

  insert into public.customer_offers (restaurant_id, title, body, coupon_id, valid_until, created_by)
  values (p_restaurant_id, trim(p_title), trim(p_body), p_coupon_id, p_valid_until, auth.uid())
  returning id into v_offer;

  insert into public.customer_offer_recipients (offer_id, restaurant_id, customer_id)
  select v_offer, p_restaurant_id, c.id
  from public.customers c
  where c.restaurant_id = p_restaurant_id and c.user_id is not null;
  get diagnostics v_count = row_count;

  update public.customer_offers set recipients_count = v_count where id = v_offer;
  return jsonb_build_object('id', v_offer, 'recipients', v_count);
end;
$$;

-- -----------------------------------------------------------------------------
-- Sign-up: link the verified phone to this restaurant's customer record
-- -----------------------------------------------------------------------------
create or replace function public.claim_customer_account(
  p_restaurant_slug text,
  p_guest_token_hash text default null,
  p_full_name text default null,
  p_marketing_consent boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_phone text;
  v_digits text;
  v_restaurant public.restaurants;
  v_customer public.customers;
  v_name text := nullif(trim(coalesce(p_full_name, '')), '');
  v_guest public.table_session_guests;
  v_inv public.invoices;
  v_cfg jsonb;
  v_points integer;
  v_earned public.invoices;
  v_credit public.customer_wallet_credits;
  v_granted boolean := false;
begin
  if v_uid is null then
    raise exception 'forbidden';
  end if;
  select phone into v_phone from auth.users where id = v_uid and phone_confirmed_at is not null;
  v_digits := regexp_replace(coalesce(v_phone, ''), '\D', '', 'g');
  if length(v_digits) not between 6 and 15 then
    raise exception 'phone_required';
  end if;
  if v_name is not null and length(v_name) > 120 then
    raise exception 'invalid_request';
  end if;

  select * into v_restaurant from public.restaurants
  where slug = lower(trim(p_restaurant_slug)) and status in ('trial', 'active');
  if v_restaurant.id is null then
    raise exception 'not_found';
  end if;

  -- This user's record here, else one the staff created with the same number.
  select * into v_customer from public.customers
  where restaurant_id = v_restaurant.id and user_id = v_uid
  for update;
  if v_customer.id is null then
    select * into v_customer from public.customers c
    where c.restaurant_id = v_restaurant.id
      and c.phone is not null
      and (regexp_replace(c.phone, '\D', '', 'g') = v_digits
           or (v_digits ~ '^91[0-9]{10}$' and regexp_replace(c.phone, '\D', '', 'g') = substr(v_digits, 3)))
    order by (c.user_id is null) desc, c.last_seen_at desc
    limit 1
    for update;
    if v_customer.id is not null then
      -- The verified phone owner takes over the record (a re-assigned number included).
      update public.customers
         set user_id = v_uid,
             full_name = coalesce(full_name, v_name),
             operational_consent = true,
             marketing_consent = marketing_consent or coalesce(p_marketing_consent, false),
             marketing_consent_at = case when not marketing_consent and coalesce(p_marketing_consent, false) then now() else marketing_consent_at end,
             last_seen_at = now()
       where id = v_customer.id
      returning * into v_customer;
    else
      insert into public.customers (restaurant_id, user_id, full_name, phone, operational_consent, marketing_consent, marketing_consent_at)
      values (v_restaurant.id, v_uid, v_name, '+' || v_digits, true, coalesce(p_marketing_consent, false),
              case when coalesce(p_marketing_consent, false) then now() end)
      on conflict do nothing
      returning * into v_customer;
      if v_customer.id is null then
        select * into v_customer from public.customers where restaurant_id = v_restaurant.id and user_id = v_uid;
      end if;
    end if;
  else
    update public.customers
       set full_name = coalesce(full_name, v_name),
           marketing_consent = marketing_consent or coalesce(p_marketing_consent, false),
           marketing_consent_at = case when not marketing_consent and coalesce(p_marketing_consent, false) then now() else marketing_consent_at end,
           last_seen_at = now()
     where id = v_customer.id
    returning * into v_customer;
  end if;
  if v_customer.id is null then
    raise exception 'invalid_request';
  end if;

  -- The visit they just paid for (from this device's table cookie) becomes theirs,
  -- and earns points the same way a bill linked at the till would.
  if p_guest_token_hash is not null and p_guest_token_hash ~ '^[0-9a-f]{64}$' then
    v_guest := app.guest_for_feedback(p_guest_token_hash);
    if v_guest.id is not null and v_guest.restaurant_id = v_restaurant.id then
      update public.table_session_guests set customer_id = v_customer.id
       where id = v_guest.id and customer_id is null;
      select * into v_inv from public.invoices
      where table_session_id = v_guest.session_id and status = 'paid' and customer_id is null and total_minor > 0
      order by coalesce(issued_at, created_at) desc
      limit 1
      for update;
      if v_inv.id is not null then
        update public.invoices set customer_id = v_customer.id where id = v_inv.id;
        v_cfg := app.loyalty_config(v_restaurant.id);
        if coalesce((v_cfg->>'enabled')::boolean, false) then
          v_points := floor(v_inv.total_minor * coalesce((v_cfg->>'points_per_100_minor')::numeric, 0) / 100)::integer;
          if v_points > 0 then
            insert into public.loyalty_transactions (restaurant_id, customer_id, kind, points, invoice_id, note, dedupe_key, created_by)
            values (v_restaurant.id, v_customer.id, 'earn', v_points, v_inv.id,
                    'Bill ' || coalesce(v_inv.invoice_number, ''), 'earn:' || v_inv.id, v_uid)
            on conflict (dedupe_key) do nothing;
          end if;
        end if;
      end if;
    end if;
  end if;

  -- Welcome credit, once, after a paid bill.
  v_cfg := app.welcome_credit_config(v_restaurant.id);
  if coalesce((v_cfg->>'enabled')::boolean, false)
     and coalesce((v_cfg->>'amount_minor')::bigint, 0) > 0 then
    select * into v_earned from public.invoices
    where customer_id = v_customer.id and restaurant_id = v_restaurant.id and status = 'paid'
    order by coalesce(issued_at, created_at) desc
    limit 1;
    if v_earned.id is not null then
      insert into public.customer_wallet_credits (
        restaurant_id, customer_id, kind, claimed_phone, amount_minor, min_bill_minor, expires_at,
        earned_invoice_id, earned_session_id)
      values (
        v_restaurant.id, v_customer.id, 'welcome', v_digits,
        (v_cfg->>'amount_minor')::bigint,
        greatest(0, coalesce((v_cfg->>'min_bill_minor')::bigint, 0)),
        case when nullif(v_cfg->>'expiry_days', '') is not null
             then now() + make_interval(days => (v_cfg->>'expiry_days')::integer) end,
        v_earned.id, v_earned.table_session_id)
      on conflict do nothing
      returning * into v_credit;
      if v_credit.id is not null then
        v_granted := true;
        insert into public.customer_wallet_events (restaurant_id, credit_id, customer_id, kind, amount_minor, invoice_id, note, created_by)
        values (v_restaurant.id, v_credit.id, v_customer.id, 'granted', v_credit.amount_minor, v_earned.id, 'Welcome credit for signing up', v_uid);
      end if;
    end if;
  end if;

  return jsonb_build_object(
    'customer_id', v_customer.id,
    'credit_granted', v_granted,
    'credit_amount_minor', case when v_granted then v_credit.amount_minor end,
    'credit_expires_at', case when v_granted then v_credit.expires_at end
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- Apply a credit on a draft bill (cashier)
-- -----------------------------------------------------------------------------
create or replace function public.apply_wallet_credit(p_invoice_id uuid, p_credit_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inv public.invoices;
  v_credit public.customer_wallet_credits;
  v_amount bigint;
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

  select * into v_credit from public.customer_wallet_credits
  where id = p_credit_id and restaurant_id = v_inv.restaurant_id
  for update;
  if v_credit.id is null or v_credit.customer_id is distinct from v_inv.customer_id then
    raise exception 'wallet_credit_invalid';
  end if;
  if v_credit.redeemed_discount_id is not null then
    raise exception 'wallet_credit_used';
  end if;
  if v_credit.expires_at is not null and v_credit.expires_at <= now() then
    raise exception 'wallet_credit_expired';
  end if;
  if v_credit.earned_invoice_id = v_inv.id
     or (v_credit.earned_session_id is not null and v_credit.earned_session_id = v_inv.table_session_id) then
    raise exception 'wallet_credit_same_visit';
  end if;
  if exists (select 1 from public.invoice_discounts where invoice_id = v_inv.id and wallet_credit_id is not null) then
    raise exception 'wallet_already_applied';
  end if;

  perform app.recalculate_invoice(v_inv.id);
  select * into v_inv from public.invoices where id = p_invoice_id;
  if v_inv.subtotal_minor < v_credit.min_bill_minor then
    raise exception 'wallet_min_bill';
  end if;
  v_amount := least(v_credit.amount_minor, greatest(0, v_inv.subtotal_minor - v_inv.discount_minor));
  if v_amount <= 0 then
    raise exception 'wallet_exceeds_bill';
  end if;

  insert into public.invoice_discounts (
    restaurant_id, invoice_id, discount_type, value, amount_minor, reason,
    requires_approval, approved_by, approved_at, created_by, wallet_credit_id
  )
  values (
    v_inv.restaurant_id, v_inv.id, 'fixed', v_amount, v_amount, 'Welcome credit',
    false, auth.uid(), now(), auth.uid(), v_credit.id
  )
  returning id into v_discount_id;

  update public.customer_wallet_credits
     set redeemed_invoice_id = v_inv.id,
         redeemed_discount_id = v_discount_id,
         redeemed_amount_minor = v_amount,
         redeemed_at = now()
   where id = v_credit.id;

  insert into public.customer_wallet_events (restaurant_id, credit_id, customer_id, kind, amount_minor, invoice_id, note, created_by)
  values (v_inv.restaurant_id, v_credit.id, v_inv.customer_id, 'applied', v_amount, v_inv.id, 'Applied on a bill', auth.uid());

  perform app.recalculate_invoice(v_inv.id);
  return v_discount_id;
end;
$$;

-- Give a credit back (discount removed, bill voided or refunded). Idempotent.
create or replace function app.release_wallet_credit(p_discount_id uuid, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_credit public.customer_wallet_credits;
begin
  update public.customer_wallet_credits
     set redeemed_invoice_id = null, redeemed_discount_id = null, redeemed_amount_minor = null, redeemed_at = null
   where redeemed_discount_id = p_discount_id
  returning * into v_credit;
  if v_credit.id is not null then
    insert into public.customer_wallet_events (restaurant_id, credit_id, customer_id, kind, amount_minor, invoice_id, note, created_by)
    values (v_credit.restaurant_id, v_credit.id, v_credit.customer_id, 'released', v_credit.amount_minor, null, p_note, auth.uid());
  end if;
end;
$$;

create or replace function app.wallet_discount_deleted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.wallet_credit_id is not null then
    perform app.release_wallet_credit(old.id, 'Removed from the bill');
  end if;
  return old;
end;
$$;
create trigger invoice_discounts_wallet_release
  before delete on public.invoice_discounts
  for each row execute function app.wallet_discount_deleted();

create or replace function app.invoice_wallet_sync()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_disc record;
begin
  -- The credit belongs to the bill's customer: don't let it move to someone else on a
  -- draft (paid bills keep their history even if the customer is later deleted).
  if new.customer_id is distinct from old.customer_id and old.status = 'draft'
     and exists (select 1 from public.invoice_discounts where invoice_id = new.id and wallet_credit_id is not null) then
    raise exception 'wallet_applied';
  end if;
  if new.status in ('void', 'refunded') and old.status is distinct from new.status then
    for v_disc in select id from public.invoice_discounts where invoice_id = new.id and wallet_credit_id is not null loop
      perform app.release_wallet_credit(v_disc.id, case when new.status = 'void' then 'Bill voided' else 'Bill refunded' end);
    end loop;
  end if;
  return new;
end;
$$;
create trigger invoices_wallet_sync
  before update of status, customer_id on public.invoices
  for each row execute function app.invoice_wallet_sync();

-- -----------------------------------------------------------------------------
-- Wallet credits don't count towards the 20% staff-discount approval limit
-- (same as 20261208000100, plus 'and wallet_credit_id is null').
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
    where invoice_id = v_inv.id and coupon_id is null and loyalty_points is null and wallet_credit_id is null;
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

-- -----------------------------------------------------------------------------
-- What a restaurant shows anyone before sign-in (name, brand, the welcome offer)
-- -----------------------------------------------------------------------------
create or replace function public.customer_restaurant(p_restaurant_slug text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', r.id,
    'slug', r.slug,
    'name', r.name,
    'currency', r.currency,
    'brand_primary', r.brand_primary,
    'logo_path', r.logo_path,
    'welcome_credit', case when coalesce((app.welcome_credit_config(r.id)->>'enabled')::boolean, false)
                           then app.welcome_credit_config(r.id) - 'enabled' end,
    'loyalty_enabled', coalesce((app.loyalty_config(r.id)->>'enabled')::boolean, false)
  )
  from public.restaurants r
  where r.slug = lower(trim(p_restaurant_slug)) and r.status in ('trial', 'active');
$$;

-- -----------------------------------------------------------------------------
-- The signed-in customer's own page at one restaurant
-- -----------------------------------------------------------------------------
create or replace function public.customer_account(p_restaurant_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_restaurant public.restaurants;
  v_customer public.customers;
begin
  if v_uid is null then
    raise exception 'forbidden';
  end if;
  select * into v_restaurant from public.restaurants
  where slug = lower(trim(p_restaurant_slug)) and status in ('trial', 'active');
  if v_restaurant.id is null then
    raise exception 'not_found';
  end if;
  select * into v_customer from public.customers where restaurant_id = v_restaurant.id and user_id = v_uid;
  if v_customer.id is null then
    return jsonb_build_object('customer', null);
  end if;

  return jsonb_build_object(
    'customer', jsonb_build_object(
      'id', v_customer.id,
      'full_name', v_customer.full_name,
      'phone', v_customer.phone,
      'loyalty_points', v_customer.loyalty_points,
      'marketing_consent', v_customer.marketing_consent,
      'member_since', v_customer.created_at),
    'loyalty', app.loyalty_config(v_restaurant.id),
    'wallet', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', w.id,
        'kind', w.kind,
        'amount_minor', w.amount_minor,
        'min_bill_minor', w.min_bill_minor,
        'expires_at', w.expires_at,
        'status', case when w.redeemed_at is not null then 'used'
                       when w.expires_at is not null and w.expires_at <= now() then 'expired'
                       else 'available' end,
        'redeemed_amount_minor', w.redeemed_amount_minor,
        'redeemed_at', w.redeemed_at,
        'created_at', w.created_at) order by w.created_at desc)
      from public.customer_wallet_credits w
      where w.restaurant_id = v_restaurant.id and w.customer_id = v_customer.id), '[]'::jsonb),
    'visits', coalesce((
      select jsonb_agg(v order by v->>'date' desc)
      from (
        select jsonb_build_object(
          'id', i.id,
          'invoice_number', i.invoice_number,
          'status', i.status,
          'date', coalesce(i.issued_at, i.created_at),
          'branch', b.name,
          'subtotal_minor', i.subtotal_minor,
          'discount_minor', i.discount_minor,
          'tax_minor', i.tax_minor,
          'service_charge_minor', i.service_charge_minor,
          'total_minor', i.total_minor,
          'items', coalesce((
            select jsonb_agg(jsonb_build_object(
              'description', it.description, 'quantity', it.quantity, 'total_minor', it.total_minor) order by it.description)
            from public.invoice_items it where it.invoice_id = i.id), '[]'::jsonb),
          'points_earned', (select t.points from public.loyalty_transactions t where t.dedupe_key = 'earn:' || i.id)
        ) as v
        from public.invoices i
        join public.branches b on b.id = i.branch_id
        where i.restaurant_id = v_restaurant.id and i.customer_id = v_customer.id
          and i.status in ('issued', 'partially_paid', 'paid', 'refunded')
        order by coalesce(i.issued_at, i.created_at) desc
        limit 30
      ) x), '[]'::jsonb),
    'points_history', coalesce((
      select jsonb_agg(jsonb_build_object('kind', t.kind, 'points', t.points, 'note', t.note, 'created_at', t.created_at) order by t.created_at desc)
      from (select * from public.loyalty_transactions
            where restaurant_id = v_restaurant.id and customer_id = v_customer.id
            order by created_at desc limit 30) t), '[]'::jsonb),
    'offers', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o.id,
        'title', o.title,
        'body', o.body,
        'coupon_code', c.code,
        'valid_until', o.valid_until,
        'created_at', o.created_at) order by o.created_at desc)
      from public.customer_offer_recipients rcp
      join public.customer_offers o on o.id = rcp.offer_id
      left join public.coupons c on c.id = o.coupon_id and c.is_active and (c.ends_at is null or c.ends_at > now())
      where rcp.customer_id = v_customer.id
        and (o.valid_until is null or o.valid_until > now())), '[]'::jsonb)
  );
end;
$$;

-- Customers may switch marketing messages on or off themselves.
create or replace function public.set_customer_marketing_consent(p_restaurant_slug text, p_consent boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or p_consent is null then
    raise exception 'forbidden';
  end if;
  update public.customers c
     set marketing_consent = p_consent,
         marketing_consent_at = case when p_consent then now() else null end
   where c.user_id = v_uid
     and c.restaurant_id = (select id from public.restaurants where slug = lower(trim(p_restaurant_slug)));
  if not found then
    raise exception 'not_found';
  end if;
end;
$$;

revoke all on function app.welcome_credit_config(uuid) from public, anon, authenticated;
revoke all on function app.release_wallet_credit(uuid, text) from public, anon, authenticated;
revoke all on function app.wallet_discount_deleted() from public, anon, authenticated;
revoke all on function app.invoice_wallet_sync() from public, anon, authenticated;
revoke all on function public.update_welcome_credit_config(uuid, boolean, integer, integer, integer) from public, anon;
revoke all on function public.send_customer_offer(uuid, text, text, uuid, timestamptz) from public, anon;
revoke all on function public.claim_customer_account(text, text, text, boolean) from public, anon;
revoke all on function public.apply_wallet_credit(uuid, uuid) from public, anon;
revoke all on function public.customer_restaurant(text) from public, anon, authenticated;
revoke all on function public.customer_account(text) from public, anon;
revoke all on function public.set_customer_marketing_consent(text, boolean) from public, anon;
grant execute on function public.update_welcome_credit_config(uuid, boolean, integer, integer, integer) to authenticated;
grant execute on function public.send_customer_offer(uuid, text, text, uuid, timestamptz) to authenticated;
grant execute on function public.claim_customer_account(text, text, text, boolean) to authenticated;
grant execute on function public.apply_wallet_credit(uuid, uuid) to authenticated;
grant execute on function public.customer_restaurant(text) to service_role;
grant execute on function public.customer_account(text) to authenticated;
grant execute on function public.set_customer_marketing_consent(text, boolean) to authenticated;
