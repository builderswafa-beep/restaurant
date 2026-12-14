-- =============================================================================
-- DineOS · Scratch card fixes (20261214000100)
--
--   * Circles count only bills paid after the owner first switched the card on
--     (scratch_card_config.started_at), not older bills.
--   * When a counted bill is fully refunded, the circle it unlocked is taken back:
--     the newest scratched circle on the current card is removed with its points
--     (never below zero), and an unlocked reward not yet given is withdrawn.
--   * Index on invoices by customer, used by the card and by customer lookups.
-- =============================================================================

create index if not exists invoices_customer_idx
  on public.invoices (customer_id, restaurant_id) where customer_id is not null;

-- Cards already on keep counting from the day the card shipped.
update public.restaurant_settings
   set scratch_card_config = scratch_card_config || jsonb_build_object('started_at', '2026-12-11T00:00:00Z')
 where coalesce((scratch_card_config->>'enabled')::boolean, false)
   and scratch_card_config->>'started_at' is null;

create or replace function app.scratch_card_config(p_restaurant_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select '{"enabled":false,"points_per_round":100,"reward_title":null,"reward_note":null,"started_at":null}'::jsonb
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
  v_started text := app.scratch_card_config(p_restaurant_id)->>'started_at';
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
  -- The start is set once, the first time the card is switched on.
  if p_enabled and v_started is null then
    v_started := to_jsonb(now())#>>'{}';
  end if;
  update public.restaurant_settings
     set scratch_card_config = jsonb_build_object(
           'enabled', p_enabled,
           'points_per_round', p_points_per_round,
           'reward_title', v_title,
           'reward_note', v_note,
           'started_at', v_started)
   where restaurant_id = p_restaurant_id;
end;
$$;

-- Paid bills that count towards circles: paid, not zero, issued after the card started.
create or replace function app.scratch_paid_bills(p_restaurant_id uuid, p_customer_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer from public.invoices i
  where i.restaurant_id = p_restaurant_id and i.customer_id = p_customer_id
    and i.status = 'paid' and i.total_minor > 0
    and coalesce(i.issued_at, i.created_at) >= coalesce(
          (app.scratch_card_config(p_restaurant_id)->>'started_at')::timestamptz, '-infinity'::timestamptz);
$$;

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
  v_reward public.loyalty_scratch_rewards;
begin
  if not coalesce((app.loyalty_config(p_restaurant_id)->>'enabled')::boolean, false)
     or not coalesce((v_cfg->>'enabled')::boolean, false) then
    return null;
  end if;
  select count(*)::integer into v_given from public.loyalty_scratch_rewards
  where customer_id = p_customer_id and given_at is not null;
  v_cycle := v_given + 1;
  select * into v_reward from public.loyalty_scratch_rewards
  where customer_id = p_customer_id and cycle = v_cycle;
  return jsonb_build_object(
    'cycle', v_cycle,
    'paid_dinings', least(5, greatest(0, app.scratch_paid_bills(p_restaurant_id, p_customer_id) - 5 * v_given)),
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

-- Scratching: points are deduped per circle record, so a circle taken back after a
-- refund can be earned again by a later paid bill.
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
            'scratch:' || v_inserted, v_uid)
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

-- A fully refunded bill takes back the circle it unlocked on the current card.
create or replace function app.invoice_scratch_refund()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_given integer;
  v_cycle integer;
  v_allowed integer;
  v_round public.loyalty_scratch_rounds;
  v_balance integer;
  v_take integer;
begin
  if new.customer_id is null then
    return null;
  end if;
  select count(*)::integer into v_given from public.loyalty_scratch_rewards
  where customer_id = new.customer_id and given_at is not null;
  v_cycle := v_given + 1;
  v_allowed := least(5, greatest(0, app.scratch_paid_bills(new.restaurant_id, new.customer_id) - 5 * v_given));

  loop
    select * into v_round from public.loyalty_scratch_rounds
    where customer_id = new.customer_id and cycle = v_cycle
    order by round desc limit 1;
    exit when v_round.id is null
           or (select count(*) from public.loyalty_scratch_rounds
               where customer_id = new.customer_id and cycle = v_cycle) <= v_allowed;

    select loyalty_points into v_balance from public.customers where id = new.customer_id for update;
    v_take := least(v_round.points_awarded, greatest(0, coalesce(v_balance, 0)));
    if v_take > 0 then
      insert into public.loyalty_transactions (restaurant_id, customer_id, kind, points, invoice_id, note, dedupe_key, created_by)
      values (new.restaurant_id, new.customer_id, 'adjust', -v_take, new.id,
              'Refund · scratch card ' || v_cycle || ' circle ' || v_round.round,
              'scratch-reversal:' || v_round.id, auth.uid())
      on conflict (dedupe_key) do nothing;
    end if;
    delete from public.loyalty_scratch_rounds where id = v_round.id;
    delete from public.loyalty_scratch_rewards
    where customer_id = new.customer_id and cycle = v_cycle and given_at is null;
    v_round := null;
  end loop;
  return null;
end;
$$;

create trigger invoices_scratch_refund
  after update of status on public.invoices
  for each row
  when (new.status = 'refunded' and old.status = 'paid')
  execute function app.invoice_scratch_refund();

revoke all on function app.scratch_paid_bills(uuid, uuid) from public, anon, authenticated;
revoke all on function app.invoice_scratch_refund() from public, anon, authenticated;
revoke all on function app.scratch_card_config(uuid) from public, anon, authenticated;
revoke all on function app.scratch_card_state(uuid, uuid) from public, anon, authenticated;
revoke all on function public.update_scratch_card_config(uuid, boolean, integer, text, text) from public, anon;
revoke all on function public.scratch_loyalty_pill(text, integer) from public, anon;
grant execute on function public.update_scratch_card_config(uuid, boolean, integer, text, text) to authenticated;
grant execute on function public.scratch_loyalty_pill(text, integer) to authenticated;
