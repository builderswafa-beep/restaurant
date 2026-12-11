-- =============================================================================
-- DineOS · Loyalty scratch card (20261211000400)
--
--   * The owner turns the card on in Loyalty settings, sets the points each circle
--     gives and describes the reward (restaurant_settings.scratch_card_config).
--     It only shows while the loyalty program is on.
--   * Each paid bill unlocks one of 5 circles; scratching a circle records it and
--     adds the owner's points once (loyalty_transactions, deduped per card and circle).
--   * When all 5 are scratched the reward is unlocked (loyalty_scratch_rewards).
--     Staff mark it as given from the customer panel, and a new card starts.
--   * Staff with customers.view can read circles and rewards; only these
--     functions write them.
-- =============================================================================

alter table public.restaurant_settings
  add column scratch_card_config jsonb not null default '{}'::jsonb;

create or replace function app.scratch_card_config(p_restaurant_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select '{"enabled":false,"points_per_round":100,"reward_title":null,"reward_note":null}'::jsonb
         || coalesce((select scratch_card_config from public.restaurant_settings where restaurant_id = p_restaurant_id), '{}'::jsonb);
$$;

create or replace function public.update_scratch_card_config(
  p_restaurant_id uuid,
  p_enabled boolean,
  p_points_per_round integer,
  p_reward_title text,
  p_reward_note text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_title text := nullif(trim(coalesce(p_reward_title, '')), '');
  v_note text := nullif(trim(coalesce(p_reward_note, '')), '');
begin
  if not app.has_permission(p_restaurant_id, 'settings.manage') then
    raise exception 'forbidden';
  end if;
  if p_enabled is null
     or p_points_per_round is null or p_points_per_round < 1 or p_points_per_round > 100000
     or (v_title is not null and length(v_title) not between 3 and 80)
     or (v_note is not null and length(v_note) > 200)
     or (p_enabled and v_title is null) then
    raise exception 'invalid_request';
  end if;
  update public.restaurant_settings
     set scratch_card_config = jsonb_build_object(
           'enabled', p_enabled,
           'points_per_round', p_points_per_round,
           'reward_title', v_title,
           'reward_note', v_note)
   where restaurant_id = p_restaurant_id;
end;
$$;

create table public.loyalty_scratch_rounds (
  id              uuid primary key default gen_random_uuid(),
  restaurant_id   uuid not null references public.restaurants (id) on delete cascade,
  customer_id     uuid not null,
  cycle           integer not null default 1 check (cycle >= 1),
  round           integer not null check (round between 1 and 5),
  points_awarded  integer not null check (points_awarded > 0),
  scratched_at    timestamptz not null default now(),
  foreign key (customer_id, restaurant_id) references public.customers (id, restaurant_id) on delete cascade,
  unique (restaurant_id, customer_id, cycle, round)
);
create index loyalty_scratch_rounds_customer_idx on public.loyalty_scratch_rounds (customer_id, cycle, round);

create table public.loyalty_scratch_rewards (
  id             uuid primary key default gen_random_uuid(),
  restaurant_id  uuid not null references public.restaurants (id) on delete cascade,
  customer_id    uuid not null,
  cycle          integer not null check (cycle >= 1),
  reward_title   text not null,
  unlocked_at    timestamptz not null default now(),
  given_at       timestamptz,
  given_by       uuid references auth.users (id),
  foreign key (customer_id, restaurant_id) references public.customers (id, restaurant_id) on delete cascade,
  unique (restaurant_id, customer_id, cycle)
);
create index loyalty_scratch_rewards_customer_idx on public.loyalty_scratch_rewards (customer_id, cycle);

alter table public.loyalty_scratch_rounds enable row level security;
alter table public.loyalty_scratch_rewards enable row level security;
select app.define_tenant_policies('loyalty_scratch_rounds', 'customers.view', null, null);
select app.define_tenant_policies('loyalty_scratch_rewards', 'customers.view', null, null);

-- The card a customer is on now: card number, circles unlocked/scratched, reward status.
-- Null while the loyalty program or the scratch card is off.
create or replace function app.scratch_card_state(p_restaurant_id uuid, p_customer_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_cfg jsonb := app.scratch_card_config(p_restaurant_id);
  v_given integer;
  v_cycle integer;
  v_paid integer;
  v_reward public.loyalty_scratch_rewards;
begin
  if not coalesce((app.loyalty_config(p_restaurant_id)->>'enabled')::boolean, false)
     or not coalesce((v_cfg->>'enabled')::boolean, false) then
    return null;
  end if;
  select count(*)::integer into v_given from public.loyalty_scratch_rewards
  where customer_id = p_customer_id and given_at is not null;
  v_cycle := v_given + 1;
  select count(*)::integer into v_paid from public.invoices
  where restaurant_id = p_restaurant_id and customer_id = p_customer_id and status = 'paid' and total_minor > 0;
  select * into v_reward from public.loyalty_scratch_rewards
  where customer_id = p_customer_id and cycle = v_cycle;
  return jsonb_build_object(
    'cycle', v_cycle,
    'paid_dinings', least(5, greatest(0, v_paid - 5 * v_given)),
    'scratched_rounds', coalesce((
      select jsonb_agg(r.round order by r.round) from public.loyalty_scratch_rounds r
      where r.customer_id = p_customer_id and r.cycle = v_cycle), '[]'::jsonb),
    'points_per_pill', (v_cfg->>'points_per_round')::integer,
    'reward_title', coalesce(v_reward.reward_title, v_cfg->>'reward_title'),
    'reward_note', v_cfg->>'reward_note',
    'reward_unlocked', v_reward.id is not null,
    'rewards_given', v_given
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- The customer page also returns the scratch card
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
    'scratch_card', app.scratch_card_state(v_restaurant.id, v_customer.id),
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
-- -----------------------------------------------------------------------------
-- The customer scratches one unlocked circle on their current card
-- -----------------------------------------------------------------------------
create or replace function public.scratch_loyalty_pill(p_restaurant_slug text, p_round integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_restaurant public.restaurants;
  v_customer public.customers;
  v_state jsonb;
  v_cycle integer;
  v_points integer;
  v_inserted uuid;
  v_done integer;
begin
  if v_uid is null then
    raise exception 'forbidden';
  end if;
  if p_round is null or p_round < 1 or p_round > 5 then
    raise exception 'invalid_request';
  end if;
  select * into v_restaurant from public.restaurants
  where slug = lower(trim(p_restaurant_slug)) and status in ('trial', 'active');
  if v_restaurant.id is null then
    raise exception 'not_found';
  end if;
  select * into v_customer from public.customers
  where restaurant_id = v_restaurant.id and user_id = v_uid
  for update;
  if v_customer.id is null then
    raise exception 'not_found';
  end if;

  v_state := app.scratch_card_state(v_restaurant.id, v_customer.id);
  if v_state is null then
    raise exception 'scratch_card_off';
  end if;
  v_cycle := (v_state->>'cycle')::integer;
  if (v_state->>'paid_dinings')::integer < p_round then
    raise exception 'pill_locked';
  end if;
  v_points := (v_state->>'points_per_pill')::integer;

  insert into public.loyalty_scratch_rounds (restaurant_id, customer_id, cycle, round, points_awarded)
  values (v_restaurant.id, v_customer.id, v_cycle, p_round, v_points)
  on conflict (restaurant_id, customer_id, cycle, round) do nothing
  returning id into v_inserted;

  if v_inserted is not null then
    insert into public.loyalty_transactions (restaurant_id, customer_id, kind, points, note, dedupe_key, created_by)
    values (v_restaurant.id, v_customer.id, 'earn', v_points,
            'Scratch card ' || v_cycle || ' · circle ' || p_round,
            'scratch:' || v_customer.id || ':' || v_cycle || ':' || p_round, v_uid)
    on conflict (dedupe_key) do nothing;

    select count(*)::integer into v_done from public.loyalty_scratch_rounds
    where customer_id = v_customer.id and cycle = v_cycle;
    if v_done >= 5 then
      insert into public.loyalty_scratch_rewards (restaurant_id, customer_id, cycle, reward_title)
      values (v_restaurant.id, v_customer.id, v_cycle, coalesce(v_state->>'reward_title', 'Reward'))
      on conflict (restaurant_id, customer_id, cycle) do nothing;
    end if;
  end if;

  return app.scratch_card_state(v_restaurant.id, v_customer.id) || jsonb_build_object(
    'round', p_round,
    'newly_scratched', v_inserted is not null,
    'points_awarded', case when v_inserted is not null then v_points else 0 end,
    'loyalty_points', (select c.loyalty_points from public.customers c where c.id = v_customer.id));
end;
$$;

-- -----------------------------------------------------------------------------
-- Staff hand over an unlocked reward; the customer starts a new card
-- -----------------------------------------------------------------------------
create or replace function public.give_scratch_reward(p_customer_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cust public.customers;
  v_id uuid;
begin
  select * into v_cust from public.customers where id = p_customer_id for update;
  if v_cust.id is null or not app.has_permission(v_cust.restaurant_id, 'customers.manage') then
    raise exception 'forbidden';
  end if;
  update public.loyalty_scratch_rewards
     set given_at = now(), given_by = auth.uid()
   where id = (select id from public.loyalty_scratch_rewards
               where customer_id = v_cust.id and given_at is null
               order by cycle limit 1)
  returning id into v_id;
  if v_id is null then
    raise exception 'reward_not_ready';
  end if;
end;
$$;

revoke all on function app.scratch_card_config(uuid) from public, anon, authenticated;
revoke all on function app.scratch_card_state(uuid, uuid) from public, anon, authenticated;
revoke all on function public.update_scratch_card_config(uuid, boolean, integer, text, text) from public, anon;
revoke all on function public.scratch_loyalty_pill(text, integer) from public, anon;
revoke all on function public.give_scratch_reward(uuid) from public, anon;
grant execute on function public.update_scratch_card_config(uuid, boolean, integer, text, text) to authenticated;
grant execute on function public.scratch_loyalty_pill(text, integer) to authenticated;
grant execute on function public.give_scratch_reward(uuid) to authenticated;
