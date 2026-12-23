-- =============================================================================
-- Dinezoq · Two-step login
--  Once an account has a verified authenticator device, a session that only
--  passed the password step (aal1) gets no staff, owner or platform access.
--  Accounts without a device are not affected.
-- =============================================================================

create or replace function app.second_step_ok()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'aal', '') = 'aal2'
    or not exists (
      select 1 from auth.mfa_factors f
      where f.user_id = auth.uid() and f.status = 'verified'
    );
$$;

create or replace function app.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.platform_admins pa where pa.user_id = auth.uid())
    and app.second_step_ok();
$$;

create or replace function app.is_member(p_restaurant uuid, p_branch uuid default null)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.staff_memberships m
    join public.restaurants r on r.id = m.restaurant_id
    where m.user_id = auth.uid()
      and m.restaurant_id = p_restaurant
      and m.status = 'active'
      and r.status in ('trial', 'active')
      and (p_branch is null or m.branch_id is null or m.branch_id = p_branch)
  ) and app.second_step_ok();
$$;

create or replace function app.has_permission(p_restaurant uuid, p_permission text, p_branch uuid default null)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.staff_memberships m
    join public.roles ro on ro.id = m.role_id
    join public.restaurants r on r.id = m.restaurant_id
    where m.user_id = auth.uid()
      and m.restaurant_id = p_restaurant
      and m.status = 'active'
      and r.status in ('trial', 'active')
      and (p_branch is null or m.branch_id is null or m.branch_id = p_branch)
      and (
        ro.is_owner
        or exists (
          select 1 from public.role_permissions rp
          where rp.role_id = ro.id and rp.permission_key = p_permission
        )
      )
  ) and app.second_step_ok();
$$;

revoke all on function app.second_step_ok() from public, anon;
grant execute on function app.second_step_ok() to authenticated, service_role;

-- The owner's own-row path must not go around the second step either.
alter policy restaurants_select on public.restaurants using (
  app.is_member(id)
  or (owner_user_id = (select auth.uid()) and (select app.second_step_ok()))
  or app.is_platform_admin()
);

-- Tells the app to show the code screen: signed in, has a device, no code yet.
create or replace function public.needs_second_step()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null and not app.second_step_ok();
$$;

revoke all on function public.needs_second_step() from public, anon;
grant execute on function public.needs_second_step() to authenticated;
