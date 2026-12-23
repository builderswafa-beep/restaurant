-- =============================================================================
-- Dinezoq · Staff username guard
--  Managers can reset the password of username logins. A username may therefore
--  only be put on the account that was created for it in the same restaurant,
--  never on somebody's own email account or on a pending invitation.
-- =============================================================================

create or replace function app.guard_staff_username()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.login_username is not null and not exists (
    select 1 from auth.users u
    where u.id = new.user_id
      and lower(u.email) = new.login_username || '@r-' || new.restaurant_id::text || '.staff.dineos.invalid'
  ) then
    raise exception 'A username can only be used with its own staff login' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function app.guard_staff_username() from public, anon, authenticated;

create trigger staff_memberships_username_guard
  before insert or update of login_username, user_id, restaurant_id on public.staff_memberships
  for each row execute function app.guard_staff_username();
