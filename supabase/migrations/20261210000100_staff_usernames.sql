-- Staff accounts with a username and password set by the owner (no email needed).
-- The app creates the auth user server-side; this column links the membership to
-- the username staff type on the restaurant's staff sign-in page.
alter table public.staff_memberships
  add column login_username text
    check (login_username ~ '^[a-z0-9][a-z0-9._-]{2,31}$');

create unique index staff_memberships_login_username_key
  on public.staff_memberships (restaurant_id, login_username)
  where login_username is not null;

comment on column public.staff_memberships.login_username is
  'Username for staff accounts created by the owner; unique within the restaurant.';
