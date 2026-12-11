-- =============================================================================
-- DineOS · Customer accounts, part 2: email sign-in, profile, all-restaurants home
--
--   * Customers can also sign in with a verified email (Supabase email OTP / link).
--     claim_customer_account accepts a verified phone or a verified email (staff
--     username logins, *.staff.dineos.invalid, never count). The welcome credit
--     stays one per customer, per phone and per email at each restaurant.
--   * update_customer_profile: the signed-in customer edits their own name, date
--     of birth, city and the contact they didn't sign in with.
--   * customer_memberships: every restaurant the signed-in customer belongs to,
--     with wallet balance, points and live offers (for /me).
-- =============================================================================

alter table public.customers
  add column city text check (length(city) <= 80);

alter table public.customer_wallet_credits
  alter column claimed_phone drop not null,
  add column claimed_email text check (claimed_email = lower(claimed_email) and length(claimed_email) <= 254),
  add constraint customer_wallet_credits_claimed_check check (claimed_phone is not null or claimed_email is not null);
create unique index customer_wallet_credits_welcome_email_key
  on public.customer_wallet_credits (restaurant_id, claimed_email) where kind = 'welcome' and claimed_email is not null;

-- The verified sign-in identity of the current user: phone digits and/or lower-case email.
create or replace function app.customer_identity(out phone_digits text, out email text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user auth.users;
begin
  select * into v_user from auth.users where id = auth.uid();
  if v_user.id is null then
    return;
  end if;
  if v_user.phone_confirmed_at is not null then
    phone_digits := nullif(regexp_replace(coalesce(v_user.phone, ''), '\D', '', 'g'), '');
    if phone_digits is not null and length(phone_digits) not between 6 and 15 then
      phone_digits := null;
    end if;
  end if;
  if v_user.email_confirmed_at is not null and v_user.email is not null
     and lower(v_user.email) not like '%.staff.dineos.invalid' then
    email := lower(trim(v_user.email));
  end if;
end;
$$;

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
  v_digits text;
  v_email text;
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
  select i.phone_digits, i.email into v_digits, v_email from app.customer_identity() i;
  if v_digits is null and v_email is null then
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

  -- This user's record here, else one the staff created with the same phone or email.
  select * into v_customer from public.customers
  where restaurant_id = v_restaurant.id and user_id = v_uid
  for update;
  if v_customer.id is null then
    select * into v_customer from public.customers c
    where c.restaurant_id = v_restaurant.id
      and (
        (v_digits is not null and c.phone is not null
         and (regexp_replace(c.phone, '\D', '', 'g') = v_digits
              or (v_digits ~ '^91[0-9]{10}$' and regexp_replace(c.phone, '\D', '', 'g') = substr(v_digits, 3))))
        or (v_email is not null and c.email is not null and lower(c.email) = v_email))
    order by (c.user_id is null) desc,
             (v_digits is not null and c.phone is not null) desc,
             c.last_seen_at desc
    limit 1
    for update;
    if v_customer.id is not null then
      update public.customers
         set user_id = v_uid,
             full_name = coalesce(full_name, v_name),
             email = coalesce(email, case when v_email is not null and not exists (
                       select 1 from public.customers o where o.restaurant_id = v_restaurant.id and lower(o.email) = v_email)
                     then v_email end),
             operational_consent = true,
             marketing_consent = marketing_consent or coalesce(p_marketing_consent, false),
             marketing_consent_at = case when not marketing_consent and coalesce(p_marketing_consent, false) then now() else marketing_consent_at end,
             last_seen_at = now()
       where id = v_customer.id
      returning * into v_customer;
    else
      insert into public.customers (restaurant_id, user_id, full_name, phone, email, operational_consent, marketing_consent, marketing_consent_at)
      values (v_restaurant.id, v_uid, v_name, '+' || v_digits, v_email, true, coalesce(p_marketing_consent, false),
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

  -- Welcome credit, once per customer / phone / email, after a paid bill.
  v_cfg := app.welcome_credit_config(v_restaurant.id);
  if coalesce((v_cfg->>'enabled')::boolean, false)
     and coalesce((v_cfg->>'amount_minor')::bigint, 0) > 0
     and not exists (
       select 1 from public.customer_wallet_credits w
       where w.restaurant_id = v_restaurant.id and w.kind = 'welcome'
         and ((v_digits is not null and w.claimed_phone = v_digits) or (v_email is not null and w.claimed_email = v_email))) then
    select * into v_earned from public.invoices
    where customer_id = v_customer.id and restaurant_id = v_restaurant.id and status = 'paid'
    order by coalesce(issued_at, created_at) desc
    limit 1;
    if v_earned.id is not null then
      insert into public.customer_wallet_credits (
        restaurant_id, customer_id, kind, claimed_phone, claimed_email, amount_minor, min_bill_minor, expires_at,
        earned_invoice_id, earned_session_id)
      values (
        v_restaurant.id, v_customer.id, 'welcome', v_digits, v_email,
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
-- The customer edits their own profile at one restaurant
-- -----------------------------------------------------------------------------
create or replace function public.update_customer_profile(
  p_restaurant_slug text,
  p_full_name text,
  p_birthday date,
  p_city text,
  p_email text,
  p_phone text,
  p_birthday_offers boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_digits text;
  v_email text;
  v_customer public.customers;
  v_new_email text := nullif(lower(trim(coalesce(p_email, ''))), '');
  v_new_phone text := nullif(regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g'), '');
begin
  if v_uid is null then
    raise exception 'forbidden';
  end if;
  select c.* into v_customer
  from public.customers c
  join public.restaurants r on r.id = c.restaurant_id
  where r.slug = lower(trim(p_restaurant_slug)) and c.user_id = v_uid
  for update of c;
  if v_customer.id is null then
    raise exception 'not_found';
  end if;
  if (p_full_name is not null and length(trim(p_full_name)) > 120)
     or (p_city is not null and length(trim(p_city)) > 80)
     or (p_birthday is not null and (p_birthday < date '1900-01-01' or p_birthday > current_date))
     or (v_new_email is not null and (v_new_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_new_email) > 254))
     or (v_new_phone is not null and v_new_phone !~ '^\+?[0-9]{6,15}$') then
    raise exception 'invalid_request';
  end if;

  -- The contact the customer signed in with is verified and can't be changed here.
  select i.phone_digits, i.email into v_digits, v_email from app.customer_identity() i;
  if v_email is not null then
    v_new_email := coalesce(v_customer.email, v_email);
  end if;
  if v_digits is not null then
    v_new_phone := v_customer.phone;
  end if;

  if v_new_email is not null and exists (
    select 1 from public.customers o
    where o.restaurant_id = v_customer.restaurant_id and o.id <> v_customer.id and lower(o.email) = v_new_email) then
    raise exception 'email_taken';
  end if;
  if v_new_phone is not null and v_new_phone is distinct from v_customer.phone and exists (
    select 1 from public.customers o
    where o.restaurant_id = v_customer.restaurant_id and o.id <> v_customer.id
      and regexp_replace(o.phone, '\D', '', 'g') = regexp_replace(v_new_phone, '\D', '', 'g')) then
    raise exception 'phone_taken';
  end if;

  update public.customers
     set full_name = nullif(trim(coalesce(p_full_name, '')), ''),
         birthday = p_birthday,
         city = nullif(trim(coalesce(p_city, '')), ''),
         email = v_new_email,
         phone = v_new_phone,
         birthday_offers_consent = coalesce(p_birthday_offers, birthday_offers_consent),
         last_seen_at = now()
   where id = v_customer.id;
end;
$$;

-- -----------------------------------------------------------------------------
-- Every restaurant the signed-in customer belongs to (the /me home)
-- -----------------------------------------------------------------------------
create or replace function public.customer_memberships()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'slug', r.slug,
    'name', r.name,
    'currency', r.currency,
    'brand_primary', r.brand_primary,
    'logo_path', r.logo_path,
    'full_name', c.full_name,
    'loyalty_points', c.loyalty_points,
    'loyalty_enabled', coalesce((app.loyalty_config(r.id)->>'enabled')::boolean, false),
    'wallet_minor', coalesce((
      select sum(w.amount_minor) from public.customer_wallet_credits w
      where w.customer_id = c.id and w.redeemed_at is null and (w.expires_at is null or w.expires_at > now())), 0),
    'offers', (
      select count(*) from public.customer_offer_recipients rcp
      join public.customer_offers o on o.id = rcp.offer_id
      where rcp.customer_id = c.id and (o.valid_until is null or o.valid_until > now())),
    'last_seen_at', c.last_seen_at
  ) order by c.last_seen_at desc), '[]'::jsonb)
  from public.customers c
  join public.restaurants r on r.id = c.restaurant_id
  where auth.uid() is not null and c.user_id = auth.uid() and r.status in ('trial', 'active');
$$;

-- -----------------------------------------------------------------------------
-- The customer page also returns the profile fields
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
  v_digits text;
  v_email text;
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
  select i.phone_digits, i.email into v_digits, v_email from app.customer_identity() i;

  return jsonb_build_object(
    'customer', jsonb_build_object(
      'id', v_customer.id,
      'full_name', v_customer.full_name,
      'phone', v_customer.phone,
      'email', v_customer.email,
      'birthday', v_customer.birthday,
      'city', v_customer.city,
      'birthday_offers', v_customer.birthday_offers_consent,
      'signed_in_with', case when v_digits is not null then 'phone' else 'email' end,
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

revoke all on function app.customer_identity() from public, anon, authenticated;
revoke all on function public.update_customer_profile(text, text, date, text, text, text, boolean) from public, anon;
revoke all on function public.customer_memberships() from public, anon;
grant execute on function public.update_customer_profile(text, text, date, text, text, text, boolean) to authenticated;
grant execute on function public.customer_memberships() to authenticated;
