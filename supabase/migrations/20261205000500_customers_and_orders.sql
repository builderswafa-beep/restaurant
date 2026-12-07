-- =============================================================================
-- DineOS · 0005 · Customers, orders, order items, kitchen tickets,
-- service requests, feedback, notifications
-- Orders store full name/price/tax/customization snapshots so later menu edits
-- never rewrite history.
-- =============================================================================

create table public.customers (
  id                    uuid primary key default gen_random_uuid(),
  restaurant_id         uuid not null references public.restaurants (id) on delete cascade,
  user_id               uuid references auth.users (id) on delete set null,
  full_name             text check (length(full_name) <= 120),
  phone                 text check (phone ~ '^\+?[0-9]{6,15}$'),
  email                 text check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  birthday              date,
  -- Consent is captured separately: operational (order updates) vs marketing.
  operational_consent   boolean not null default false,
  marketing_consent     boolean not null default false,
  marketing_consent_at  timestamptz,
  birthday_offers_consent boolean not null default false,
  loyalty_points        integer not null default 0 check (loyalty_points >= 0),
  tier                  text not null default 'standard',
  notes                 text,
  first_seen_at         timestamptz not null default now(),
  last_seen_at          timestamptz not null default now(),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (id, restaurant_id),
  check (phone is not null or email is not null or user_id is not null)
);
create unique index customers_phone_key on public.customers (restaurant_id, phone) where phone is not null;
create unique index customers_email_key on public.customers (restaurant_id, lower(email)) where email is not null;
create unique index customers_user_key on public.customers (restaurant_id, user_id) where user_id is not null;
select app.attach_updated_at('public.customers');

alter table public.table_session_guests
  add foreign key (customer_id, restaurant_id) references public.customers (id, restaurant_id) on delete set null (customer_id);
alter table public.reservations
  add foreign key (customer_id, restaurant_id) references public.customers (id, restaurant_id) on delete set null (customer_id);

create table public.customer_favorites (
  customer_id   uuid not null,
  item_id       uuid not null,
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  created_at    timestamptz not null default now(),
  primary key (customer_id, item_id),
  foreign key (customer_id, restaurant_id) references public.customers (id, restaurant_id) on delete cascade,
  foreign key (item_id, restaurant_id) references public.menu_items (id, restaurant_id) on delete cascade
);

-- Per-branch, per-business-day order sequence (gap-free under row lock).
create table public.order_counters (
  branch_id     uuid not null references public.branches (id) on delete cascade,
  business_date date not null,
  last_value    integer not null default 0,
  primary key (branch_id, business_date)
);

create table public.orders (
  id                    uuid primary key default gen_random_uuid(),
  restaurant_id         uuid not null references public.restaurants (id) on delete cascade,
  branch_id             uuid not null,
  table_id              uuid,
  table_session_id      uuid,
  guest_id              uuid,
  customer_id           uuid,
  order_number          text not null,
  business_date         date not null,
  order_type            public.order_type not null default 'dine_in',
  source                public.order_source not null default 'qr',
  status                public.order_status not null default 'placed',
  idempotency_key       text not null check (length(idempotency_key) between 8 and 100),
  currency              char(3) not null,
  subtotal_minor        bigint not null default 0 check (subtotal_minor >= 0),
  discount_minor        bigint not null default 0 check (discount_minor >= 0),
  tax_minor             bigint not null default 0 check (tax_minor >= 0),
  service_charge_minor  bigint not null default 0 check (service_charge_minor >= 0),
  total_minor           bigint not null default 0 check (total_minor >= 0),
  prices_include_tax    boolean not null default false,
  notes                 text check (length(notes) <= 500),
  priority              smallint not null default 0,
  estimated_ready_at    timestamptz,
  placed_by             uuid references auth.users (id),
  placed_at             timestamptz not null default now(),
  accepted_at           timestamptz,
  preparing_at          timestamptz,
  ready_at              timestamptz,
  served_at             timestamptz,
  completed_at          timestamptz,
  cancelled_at          timestamptz,
  rejection_reason      text,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (id, restaurant_id),
  unique (restaurant_id, idempotency_key),
  unique (branch_id, business_date, order_number),
  foreign key (branch_id, restaurant_id) references public.branches (id, restaurant_id),
  foreign key (table_id, restaurant_id) references public.restaurant_tables (id, restaurant_id) on delete set null (table_id),
  foreign key (table_session_id, restaurant_id) references public.table_sessions (id, restaurant_id),
  foreign key (guest_id, restaurant_id) references public.table_session_guests (id, restaurant_id) on delete set null (guest_id),
  foreign key (customer_id, restaurant_id) references public.customers (id, restaurant_id) on delete set null (customer_id),
  check (order_type <> 'dine_in' or table_id is not null or source = 'pos')
);
create index orders_branch_status_idx on public.orders (branch_id, status, placed_at desc);
create index orders_session_idx on public.orders (table_session_id);
create index orders_restaurant_date_idx on public.orders (restaurant_id, business_date);
select app.attach_updated_at('public.orders');

create table public.order_items (
  id                    uuid primary key default gen_random_uuid(),
  restaurant_id         uuid not null references public.restaurants (id) on delete cascade,
  branch_id             uuid not null,
  order_id              uuid not null,
  menu_item_id          uuid, -- reference only; snapshots below are authoritative
  variant_id            uuid,
  station_id            uuid,
  name_snapshot         text not null,
  variant_name_snapshot text,
  quantity              integer not null check (quantity between 1 and 999),
  unit_price_minor      bigint not null check (unit_price_minor >= 0),
  addons_unit_minor     bigint not null default 0 check (addons_unit_minor >= 0),
  line_subtotal_minor   bigint not null check (line_subtotal_minor >= 0),
  discount_minor        bigint not null default 0 check (discount_minor >= 0),
  tax_rate_bps          integer not null default 0,
  tax_minor             bigint not null default 0 check (tax_minor >= 0),
  line_total_minor      bigint not null check (line_total_minor >= 0),
  tax_snapshot          jsonb not null default '{}'::jsonb,
  status                public.order_item_status not null default 'pending',
  special_instructions  text check (length(special_instructions) <= 300),
  is_complimentary      boolean not null default false,
  complimentary_reason  text,
  approved_by           uuid references auth.users (id),
  prep_started_at       timestamptz,
  ready_at              timestamptz,
  served_at             timestamptz,
  stock_deducted_at     timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (id, restaurant_id),
  foreign key (order_id, restaurant_id) references public.orders (id, restaurant_id) on delete cascade,
  foreign key (menu_item_id) references public.menu_items (id) on delete set null,
  foreign key (variant_id) references public.menu_item_variants (id) on delete set null,
  foreign key (station_id) references public.kitchen_stations (id) on delete set null
);
create index order_items_order_idx on public.order_items (order_id);
create index order_items_station_idx on public.order_items (branch_id, station_id, status);
select app.attach_updated_at('public.order_items');

create table public.order_item_customizations (
  id                  uuid primary key default gen_random_uuid(),
  restaurant_id       uuid not null references public.restaurants (id) on delete cascade,
  order_item_id       uuid not null,
  addon_id            uuid references public.addons (id) on delete set null,
  kind                public.addon_group_kind not null,
  group_name_snapshot text not null,
  name_snapshot       text not null,
  unit_price_minor    bigint not null default 0 check (unit_price_minor >= 0),
  quantity            smallint not null default 1 check (quantity between 1 and 20),
  foreign key (order_item_id, restaurant_id) references public.order_items (id, restaurant_id) on delete cascade
);
create index order_item_customizations_item_idx on public.order_item_customizations (order_item_id);

create table public.order_status_history (
  id            bigint generated always as identity primary key,
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  branch_id     uuid not null,
  order_id      uuid not null,
  order_item_id uuid,
  from_status   text,
  to_status     text not null,
  actor_type    public.actor_type not null default 'staff',
  actor_user_id uuid,
  reason        text,
  created_at    timestamptz not null default now(),
  foreign key (order_id, restaurant_id) references public.orders (id, restaurant_id) on delete cascade
);
create index order_status_history_order_idx on public.order_status_history (order_id, created_at);
create trigger order_status_history_immutable before update or delete on public.order_status_history
  for each row execute function app.prevent_mutation();

create table public.kitchen_tickets (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  branch_id     uuid not null,
  order_id      uuid not null,
  station_id    uuid references public.kitchen_stations (id) on delete set null,
  status        public.order_item_status not null default 'pending',
  printed_at    timestamptz,
  accepted_at   timestamptz,
  ready_at      timestamptz,
  bumped_at     timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  foreign key (order_id, restaurant_id) references public.orders (id, restaurant_id) on delete cascade
);
create unique index kitchen_tickets_order_station_key
  on public.kitchen_tickets (order_id, coalesce(station_id, '00000000-0000-0000-0000-000000000000'::uuid));
create index kitchen_tickets_branch_idx on public.kitchen_tickets (branch_id, status, created_at);
select app.attach_updated_at('public.kitchen_tickets');

create table public.service_requests (
  id                uuid primary key default gen_random_uuid(),
  restaurant_id     uuid not null references public.restaurants (id) on delete cascade,
  branch_id         uuid not null,
  table_id          uuid not null,
  table_session_id  uuid not null,
  guest_id          uuid,
  type              public.service_request_type not null,
  status            public.service_request_status not null default 'open',
  note              text check (length(note) <= 200),
  acknowledged_by   uuid references auth.users (id),
  acknowledged_at   timestamptz,
  completed_by      uuid references auth.users (id),
  completed_at      timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  foreign key (table_id, restaurant_id) references public.restaurant_tables (id, restaurant_id) on delete cascade,
  foreign key (table_session_id, restaurant_id) references public.table_sessions (id, restaurant_id) on delete cascade
);
-- Duplicate-request protection: one open request per type per session.
create unique index service_requests_open_key
  on public.service_requests (table_session_id, type) where status in ('open', 'acknowledged');
create index service_requests_branch_idx on public.service_requests (branch_id, status, created_at desc);
select app.attach_updated_at('public.service_requests');

create table public.feedback (
  id                uuid primary key default gen_random_uuid(),
  restaurant_id     uuid not null references public.restaurants (id) on delete cascade,
  branch_id         uuid not null,
  table_session_id  uuid,
  order_id          uuid,
  guest_id          uuid,
  customer_id       uuid,
  rating            smallint not null check (rating between 1 and 5),
  food_rating       smallint check (food_rating between 1 and 5),
  service_rating    smallint check (service_rating between 1 and 5),
  comment           text check (length(comment) <= 1000),
  created_at        timestamptz not null default now(),
  foreign key (table_session_id, restaurant_id) references public.table_sessions (id, restaurant_id) on delete set null (table_session_id)
);
create unique index feedback_guest_session_key on public.feedback (table_session_id, guest_id) where guest_id is not null;
create index feedback_restaurant_idx on public.feedback (restaurant_id, created_at desc);

create table public.notifications (
  id                  uuid primary key default gen_random_uuid(),
  restaurant_id       uuid not null references public.restaurants (id) on delete cascade,
  branch_id           uuid,
  recipient_user_id   uuid references auth.users (id) on delete cascade, -- direct
  audience_permission text references public.permissions (key),        -- or everyone holding it
  type                text not null,
  title               text not null,
  body                text,
  data                jsonb not null default '{}'::jsonb,
  entity_type         text,
  entity_id           uuid,
  created_at          timestamptz not null default now(),
  check (recipient_user_id is not null or audience_permission is not null)
);
create index notifications_branch_idx on public.notifications (restaurant_id, branch_id, created_at desc);
create index notifications_recipient_idx on public.notifications (recipient_user_id, created_at desc) where recipient_user_id is not null;

create table public.notification_reads (
  notification_id uuid not null references public.notifications (id) on delete cascade,
  user_id         uuid not null references auth.users (id) on delete cascade,
  read_at         timestamptz not null default now(),
  primary key (notification_id, user_id)
);
