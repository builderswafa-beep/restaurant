-- =============================================================================
-- DineOS · 0003 · Dining areas, tables, QR tokens, table sessions, reservations
-- =============================================================================

create table public.dining_areas (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  branch_id     uuid not null,
  name          text not null check (length(trim(name)) between 1 and 80),
  floor_label   text,
  sort_order    integer not null default 0,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  foreign key (branch_id, restaurant_id) references public.branches (id, restaurant_id) on delete cascade,
  unique (id, restaurant_id)
);
create unique index dining_areas_name_key on public.dining_areas (branch_id, lower(name));
select app.attach_updated_at('public.dining_areas');

create table public.restaurant_tables (
  id                  uuid primary key default gen_random_uuid(),
  restaurant_id       uuid not null references public.restaurants (id) on delete cascade,
  branch_id           uuid not null,
  dining_area_id      uuid,
  label               text not null check (length(trim(label)) between 1 and 40),
  table_number        integer check (table_number > 0),
  capacity            smallint not null default 4 check (capacity between 1 and 100),
  status              public.table_status not null default 'available',
  is_enabled          boolean not null default true,
  merged_into_table_id uuid references public.restaurant_tables (id) on delete set null,
  assigned_waiter_id  uuid references auth.users (id) on delete set null,
  sort_order          integer not null default 0,
  pos_x               numeric(6,2), -- optional floor-plan coordinates
  pos_y               numeric(6,2),
  status_changed_at   timestamptz not null default now(),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  foreign key (branch_id, restaurant_id) references public.branches (id, restaurant_id) on delete cascade,
  foreign key (dining_area_id, restaurant_id) references public.dining_areas (id, restaurant_id) on delete set null (dining_area_id),
  unique (id, restaurant_id),
  check (merged_into_table_id is null or merged_into_table_id <> id)
);
create unique index restaurant_tables_label_key on public.restaurant_tables (branch_id, lower(label));
create index restaurant_tables_branch_idx on public.restaurant_tables (branch_id, status);
create index restaurant_tables_waiter_idx on public.restaurant_tables (assigned_waiter_id) where assigned_waiter_id is not null;
select app.attach_updated_at('public.restaurant_tables');
create trigger tables_plan_limit before insert on public.restaurant_tables
  for each row execute function app.enforce_plan_limit('max_tables');

create or replace function app.track_table_status_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    new.status_changed_at := now();
  end if;
  if not new.is_enabled then
    new.status := 'disabled';
  elsif old.status = 'disabled' and new.is_enabled and new.status = 'disabled' then
    new.status := 'available';
  end if;
  return new;
end;
$$;
create trigger restaurant_tables_status before update on public.restaurant_tables
  for each row execute function app.track_table_status_change();

-- Opaque QR tokens. The token is printed on the physical table card, so it is
-- treated as a locator (not a password): readable by staff with tables.manage
-- so QR cards can be re-downloaded, never exposed to anonymous clients except
-- through the server-side resolver. Regeneration revokes the previous token.
create table public.table_qr_tokens (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  branch_id     uuid not null,
  table_id      uuid not null,
  token         text not null unique check (token ~ '^[A-Za-z0-9_-]{22,64}$'),
  is_active     boolean not null default true,
  created_by    uuid references auth.users (id),
  created_at    timestamptz not null default now(),
  revoked_at    timestamptz,
  revoked_by    uuid references auth.users (id),
  foreign key (table_id, restaurant_id) references public.restaurant_tables (id, restaurant_id) on delete cascade,
  foreign key (branch_id, restaurant_id) references public.branches (id, restaurant_id) on delete cascade
);
create unique index table_qr_tokens_active_key on public.table_qr_tokens (table_id) where is_active;

create table public.table_sessions (
  id                    uuid primary key default gen_random_uuid(),
  restaurant_id         uuid not null references public.restaurants (id) on delete cascade,
  branch_id             uuid not null,
  table_id              uuid not null,
  status                public.table_session_status not null default 'active',
  opened_via            public.order_source not null default 'qr',
  opened_by             uuid references auth.users (id),
  party_size            smallint check (party_size between 1 and 100),
  waiter_id             uuid references auth.users (id) on delete set null,
  join_pin              text check (join_pin ~ '^[0-9]{4,6}$'),
  join_pin_rotated_at   timestamptz,
  -- Unguessable topic for customer-facing realtime broadcasts.
  realtime_channel      text not null unique default app.random_token(),
  merged_into_session_id uuid references public.table_sessions (id),
  notes                 text,
  opened_at             timestamptz not null default now(),
  last_activity_at      timestamptz not null default now(),
  closed_at             timestamptz,
  closed_by             uuid references auth.users (id),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  foreign key (table_id, restaurant_id) references public.restaurant_tables (id, restaurant_id) on delete cascade,
  foreign key (branch_id, restaurant_id) references public.branches (id, restaurant_id) on delete cascade,
  unique (id, restaurant_id)
);
-- At most one open session per table.
create unique index table_sessions_one_open_key on public.table_sessions (table_id) where status in ('active', 'closing');
create index table_sessions_branch_idx on public.table_sessions (branch_id, status, opened_at desc);
select app.attach_updated_at('public.table_sessions');

-- One row per customer device that joined a session. The bearer token lives in
-- an httpOnly cookie; only its sha256 hash is stored.
create table public.table_session_guests (
  id              uuid primary key default gen_random_uuid(),
  restaurant_id   uuid not null references public.restaurants (id) on delete cascade,
  branch_id       uuid not null,
  session_id      uuid not null,
  token_hash      text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  status          public.guest_status not null default 'approved',
  display_name    text check (length(display_name) <= 40),
  customer_id     uuid,
  approved_by     uuid references auth.users (id),
  approved_at     timestamptz,
  user_agent      text,
  last_seen_at    timestamptz not null default now(),
  expires_at      timestamptz not null,
  created_at      timestamptz not null default now(),
  foreign key (session_id, restaurant_id) references public.table_sessions (id, restaurant_id) on delete cascade,
  unique (id, restaurant_id)
);
create index table_session_guests_session_idx on public.table_session_guests (session_id);

create table public.reservations (
  id              uuid primary key default gen_random_uuid(),
  restaurant_id   uuid not null references public.restaurants (id) on delete cascade,
  branch_id       uuid not null,
  table_id        uuid,
  customer_id     uuid,
  guest_name      text not null check (length(trim(guest_name)) between 1 and 120),
  guest_phone     text,
  guest_email     text,
  party_size      smallint not null check (party_size between 1 and 100),
  starts_at       timestamptz not null,
  ends_at         timestamptz not null,
  status          public.reservation_status not null default 'pending',
  source          text not null default 'staff' check (source in ('staff', 'online', 'phone', 'walk_in')),
  contact_consent boolean not null default false,
  notes           text,
  cancelled_reason text,
  created_by      uuid references auth.users (id),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  foreign key (branch_id, restaurant_id) references public.branches (id, restaurant_id) on delete cascade,
  foreign key (table_id, restaurant_id) references public.restaurant_tables (id, restaurant_id) on delete set null (table_id),
  check (ends_at > starts_at),
  -- Conflicting reservations for the same table are impossible at the database level.
  constraint reservations_no_overlap exclude using gist (
    table_id with =,
    tstzrange(starts_at, ends_at, '[)') with &&
  ) where (table_id is not null and status in ('pending', 'confirmed', 'seated'))
);
create index reservations_branch_time_idx on public.reservations (branch_id, starts_at);
select app.attach_updated_at('public.reservations');
