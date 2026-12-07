-- =============================================================================
-- DineOS · 0008 · Staff shifts, support, announcements, rate limiting,
-- restaurant onboarding function
-- =============================================================================

create table public.staff_shifts (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  branch_id     uuid not null,
  user_id       uuid not null references auth.users (id) on delete cascade,
  clock_in_at   timestamptz not null default now(),
  clock_out_at  timestamptz,
  notes         text,
  foreign key (branch_id, restaurant_id) references public.branches (id, restaurant_id),
  check (clock_out_at is null or clock_out_at > clock_in_at)
);
create unique index staff_shifts_open_key on public.staff_shifts (user_id, restaurant_id) where clock_out_at is null;

create table public.support_tickets (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  opened_by     uuid references auth.users (id),
  subject       text not null check (length(trim(subject)) between 3 and 200),
  body          text not null check (length(body) <= 5000),
  status        public.support_status not null default 'open',
  priority      text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  assigned_to   uuid references auth.users (id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
select app.attach_updated_at('public.support_tickets');

create table public.platform_announcements (
  id          uuid primary key default gen_random_uuid(),
  title       text not null,
  body        text not null,
  severity    text not null default 'info' check (severity in ('info', 'warning', 'critical')),
  starts_at   timestamptz not null default now(),
  ends_at     timestamptz,
  created_by  uuid references auth.users (id),
  created_at  timestamptz not null default now()
);

-- Fixed-window rate limiter usable from serverless functions without Redis.
-- Accessible only to the service role.
create table public.rate_limits (
  key           text primary key,
  window_start  timestamptz not null,
  hits          integer not null
);

create or replace function public.rate_limit_hit(p_key text, p_limit integer, p_window_seconds integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := now();
  v_hits integer;
begin
  insert into public.rate_limits as rl (key, window_start, hits)
  values (p_key, v_now, 1)
  on conflict (key) do update
    set hits = case when rl.window_start < v_now - make_interval(secs => p_window_seconds) then 1 else rl.hits + 1 end,
        window_start = case when rl.window_start < v_now - make_interval(secs => p_window_seconds) then v_now else rl.window_start end
  returning hits into v_hits;
  return v_hits <= p_limit;
end;
$$;
revoke all on function public.rate_limit_hit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.rate_limit_hit(text, integer, integer) to service_role;

-- -----------------------------------------------------------------------------
-- Onboarding: creates a restaurant with settings, first branch, restaurant-
-- scoped copies of the system roles, owner membership and a trial subscription.
-- Called by an authenticated user for themselves (self-serve signup), or by a
-- platform admin on behalf of another user (p_owner_user_id).
-- -----------------------------------------------------------------------------
create or replace function public.create_restaurant(
  p_name text,
  p_slug text,
  p_branch_name text,
  p_branch_code text default 'MAIN',
  p_currency char(3) default 'INR',
  p_timezone text default 'Asia/Kolkata',
  p_plan_code text default null,
  p_owner_user_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid := auth.uid();
  v_owner uuid;
  v_restaurant uuid;
  v_branch uuid;
  v_plan public.subscription_plans%rowtype;
  v_owner_role uuid;
begin
  if v_caller is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if p_owner_user_id is not null and p_owner_user_id <> v_caller then
    if not app.is_platform_admin() then
      raise exception 'Only platform administrators can onboard restaurants for other users' using errcode = '42501';
    end if;
    v_owner := p_owner_user_id;
  else
    v_owner := v_caller;
    if not app.is_platform_admin() then
      -- Self-serve signup must be switched on by the platform, and is capped
      -- per user to prevent abuse.
      if not exists (
        select 1 from public.feature_flags
        where key = 'platform.self_signup' and restaurant_id is null and enabled
      ) then
        raise exception 'Self-serve restaurant signup is disabled' using errcode = '42501',
          hint = 'Ask a platform administrator to onboard your restaurant.';
      end if;
      if (select count(*) from public.restaurants where owner_user_id = v_caller) >= 3 then
        raise exception 'Restaurant limit per account reached' using errcode = 'P0402';
      end if;
    end if;
  end if;

  if p_slug !~ '^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])$' then
    raise exception 'Invalid restaurant URL slug' using errcode = '22023';
  end if;

  select * into v_plan from public.subscription_plans
   where is_active and (
     (p_plan_code is not null and code = p_plan_code)
     or (p_plan_code is null and is_public)
   )
   order by sort_order, price_minor
   limit 1;
  if v_plan.id is null then
    raise exception 'No active subscription plan is configured' using errcode = 'P0001',
      hint = 'A platform administrator must create at least one subscription plan.';
  end if;

  insert into public.restaurants (slug, name, owner_user_id, currency, timezone, status)
  values (lower(p_slug), trim(p_name), v_owner, upper(p_currency), p_timezone, 'trial')
  returning id into v_restaurant;

  insert into public.restaurant_settings (restaurant_id) values (v_restaurant);

  insert into public.restaurant_subscriptions (restaurant_id, plan_id, status, trial_ends_at, current_period_start, current_period_end)
  values (v_restaurant, v_plan.id, 'trialing', now() + make_interval(days => v_plan.trial_days), now(), now() + make_interval(days => v_plan.trial_days));

  insert into public.branches (restaurant_id, name, code)
  values (v_restaurant, trim(p_branch_name), upper(p_branch_code))
  returning id into v_branch;

  -- Copy system role templates into restaurant-owned, customizable roles.
  insert into public.roles (restaurant_id, key, name, description, is_system, is_owner)
  select v_restaurant, r.key, r.name, r.description, true, r.is_owner
  from public.roles r where r.restaurant_id is null and r.is_system;

  insert into public.role_permissions (role_id, permission_key)
  select nr.id, rp.permission_key
  from public.roles tr
  join public.role_permissions rp on rp.role_id = tr.id
  join public.roles nr on nr.restaurant_id = v_restaurant and nr.key = tr.key
  where tr.restaurant_id is null;

  select id into v_owner_role from public.roles where restaurant_id = v_restaurant and is_owner;

  insert into public.staff_memberships (restaurant_id, user_id, role_id, branch_id, status, activated_at, invited_by, display_name, invited_email)
  select v_restaurant, v_owner, v_owner_role, null, 'active', now(), v_caller, p.full_name, u.email
  from auth.users u left join public.profiles p on p.id = u.id
  where u.id = v_owner;

  -- Sensible defaults the owner can edit: one kitchen station.
  insert into public.kitchen_stations (restaurant_id, name, code, sort_order)
  values (v_restaurant, 'Main kitchen', 'main', 0);

  return v_restaurant;
end;
$$;
revoke all on function public.create_restaurant(text, text, text, text, char, text, text, uuid) from public, anon;
grant execute on function public.create_restaurant(text, text, text, text, char, text, text, uuid) to authenticated;
