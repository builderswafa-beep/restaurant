-- =============================================================================
-- DineOS · 0002 · Tenancy, subscriptions, staff access control, audit log
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Platform (SaaS) level
-- -----------------------------------------------------------------------------
create table public.platform_admins (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  created_at  timestamptz not null default now(),
  created_by  uuid references auth.users (id)
);

create table public.subscription_plans (
  id                uuid primary key default gen_random_uuid(),
  code              text not null unique check (code ~ '^[a-z0-9_-]{2,40}$'),
  name              text not null,
  description       text,
  price_minor       bigint not null default 0 check (price_minor >= 0),
  currency          char(3) not null default 'INR',
  billing_interval  text not null default 'month' check (billing_interval in ('month', 'year')),
  trial_days        integer not null default 14 check (trial_days >= 0),
  max_branches      integer not null default 1 check (max_branches > 0),
  max_tables        integer not null default 20 check (max_tables > 0),
  max_staff         integer not null default 10 check (max_staff > 0),
  max_storage_mb    integer not null default 1024 check (max_storage_mb > 0),
  features          jsonb not null default '{}'::jsonb,
  is_public         boolean not null default true,
  is_active         boolean not null default true,
  sort_order        integer not null default 0,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
select app.attach_updated_at('public.subscription_plans');

create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  full_name   text,
  phone       text,
  avatar_path text,
  locale      text not null default 'en',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
select app.attach_updated_at('public.profiles');

-- -----------------------------------------------------------------------------
-- Restaurants (tenants) and branches
-- -----------------------------------------------------------------------------
create table public.restaurants (
  id              uuid primary key default gen_random_uuid(),
  slug            text not null check (slug ~ '^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])$'),
  name            text not null check (length(trim(name)) between 2 and 120),
  legal_name      text,
  status          public.restaurant_status not null default 'trial',
  owner_user_id   uuid not null references auth.users (id),
  logo_path       text,
  cover_path      text,
  brand_primary   text not null default '#9a3412' check (brand_primary ~ '^#[0-9a-fA-F]{6}$'),
  brand_accent    text not null default '#1c1917' check (brand_accent ~ '^#[0-9a-fA-F]{6}$'),
  currency        char(3) not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  timezone        text not null default 'Asia/Kolkata',
  default_locale  text not null default 'en',
  tax_registration_id text, -- e.g. GSTIN; verified by the restaurant, not by DineOS
  custom_domain   text,
  suspended_at    timestamptz,
  suspended_reason text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create unique index restaurants_slug_key on public.restaurants (lower(slug));
create unique index restaurants_custom_domain_key on public.restaurants (lower(custom_domain)) where custom_domain is not null;
create index restaurants_owner_idx on public.restaurants (owner_user_id);
select app.attach_updated_at('public.restaurants');

create table public.restaurant_settings (
  restaurant_id                 uuid primary key references public.restaurants (id) on delete cascade,
  welcome_message               text,
  prices_include_tax            boolean not null default false,
  service_charge_bps            integer not null default 0 check (service_charge_bps between 0 and 5000),
  service_charge_label          text not null default 'Service charge',
  require_table_pin             boolean not null default false,
  require_waiter_approval       boolean not null default false,
  guest_session_ttl_minutes     integer not null default 240 check (guest_session_ttl_minutes between 15 and 1440),
  allow_customer_bill_request   boolean not null default true,
  allow_shared_table_bill       boolean not null default true,
  stock_deduction_policy        public.stock_deduction_policy not null default 'on_accept',
  auto_disable_out_of_stock     boolean not null default false,
  kitchen_delay_minutes         integer not null default 20 check (kitchen_delay_minutes between 1 and 240),
  order_number_prefix           text not null default '' check (length(order_number_prefix) <= 6),
  invoice_prefix                text not null default 'INV' check (length(invoice_prefix) <= 10),
  receipt_header                text,
  receipt_footer                text,
  enabled_languages             text[] not null default array['en'],
  menu_layout                   jsonb not null default '{"style":"editorial","show_images":true}'::jsonb,
  loyalty_config                jsonb not null default '{"enabled":false,"points_per_100_minor":1,"redeem_value_minor":100}'::jsonb,
  online_reservations_enabled   boolean not null default false,
  reservation_slot_minutes      integer not null default 90 check (reservation_slot_minutes between 15 and 480),
  notification_sound            text not null default 'chime',
  updated_at                    timestamptz not null default now()
);
select app.attach_updated_at('public.restaurant_settings');

create table public.restaurant_subscriptions (
  id                      uuid primary key default gen_random_uuid(),
  restaurant_id           uuid not null references public.restaurants (id) on delete cascade,
  plan_id                 uuid not null references public.subscription_plans (id),
  status                  public.subscription_status not null default 'trialing',
  trial_ends_at           timestamptz,
  current_period_start    timestamptz,
  current_period_end      timestamptz,
  cancel_at               timestamptz,
  provider                public.payment_provider not null default 'manual',
  provider_subscription_id text,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);
-- One live subscription per restaurant.
create unique index restaurant_subscriptions_live_key
  on public.restaurant_subscriptions (restaurant_id)
  where status in ('trialing', 'active', 'past_due');
select app.attach_updated_at('public.restaurant_subscriptions');

create table public.feature_flags (
  id            uuid primary key default gen_random_uuid(),
  key           text not null check (key ~ '^[a-z0-9_.]{2,60}$'),
  restaurant_id uuid references public.restaurants (id) on delete cascade, -- null = platform default
  enabled       boolean not null default false,
  config        jsonb not null default '{}'::jsonb,
  updated_at    timestamptz not null default now()
);
create unique index feature_flags_scope_key
  on public.feature_flags (key, coalesce(restaurant_id, '00000000-0000-0000-0000-000000000000'::uuid));
select app.attach_updated_at('public.feature_flags');

create table public.branches (
  id              uuid primary key default gen_random_uuid(),
  restaurant_id   uuid not null references public.restaurants (id) on delete cascade,
  name            text not null check (length(trim(name)) between 2 and 120),
  code            text not null check (code ~ '^[A-Z0-9]{2,8}$'),
  address_line1   text,
  address_line2   text,
  city            text,
  state           text,
  postal_code     text,
  country         char(2) not null default 'IN',
  phone           text,
  timezone        text, -- null → restaurant timezone
  tax_registration_id text,
  opening_hours   jsonb not null default '{}'::jsonb, -- {"mon":[["09:00","23:00"]],...}
  is_open_override boolean, -- null = follow opening_hours, true/false = manual override
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (restaurant_id, code),
  unique (id, restaurant_id) -- target for composite tenant-consistency FKs
);
select app.attach_updated_at('public.branches');

-- -----------------------------------------------------------------------------
-- Roles & permissions
-- -----------------------------------------------------------------------------
create table public.permissions (
  key         text primary key check (key ~ '^[a-z_]+\.[a-z_]+$'),
  module      text not null,
  description text not null
);

create table public.roles (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid references public.restaurants (id) on delete cascade, -- null = system template
  key           text not null check (key ~ '^[a-z_]{2,40}$'),
  name          text not null,
  description   text,
  is_system     boolean not null default false,
  is_owner      boolean not null default false, -- owner role implicitly holds every permission
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (id, restaurant_id)
);
create unique index roles_scope_key
  on public.roles (coalesce(restaurant_id, '00000000-0000-0000-0000-000000000000'::uuid), key);
select app.attach_updated_at('public.roles');

create table public.role_permissions (
  role_id         uuid not null references public.roles (id) on delete cascade,
  permission_key  text not null references public.permissions (key) on delete cascade,
  primary key (role_id, permission_key)
);

create table public.staff_memberships (
  id                uuid primary key default gen_random_uuid(),
  restaurant_id     uuid not null references public.restaurants (id) on delete cascade,
  user_id           uuid references auth.users (id) on delete cascade, -- null until invite accepted
  invited_email     text,
  role_id           uuid not null,
  branch_id         uuid, -- null = all branches
  status            public.membership_status not null default 'invited',
  display_name      text,
  invite_token_hash text unique,
  invite_expires_at timestamptz,
  invited_by        uuid references auth.users (id),
  activated_at      timestamptz,
  deactivated_at    timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  foreign key (role_id, restaurant_id) references public.roles (id, restaurant_id),
  foreign key (branch_id, restaurant_id) references public.branches (id, restaurant_id) on delete cascade,
  check (user_id is not null or invited_email is not null)
);
create unique index staff_memberships_user_scope_key
  on public.staff_memberships (restaurant_id, user_id, coalesce(branch_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where user_id is not null;
create unique index staff_memberships_invite_scope_key
  on public.staff_memberships (restaurant_id, lower(invited_email))
  where status = 'invited';
create index staff_memberships_user_idx on public.staff_memberships (user_id) where status = 'active';
select app.attach_updated_at('public.staff_memberships');

-- -----------------------------------------------------------------------------
-- Audit log (append-only)
-- -----------------------------------------------------------------------------
create table public.audit_logs (
  id            bigint generated always as identity primary key,
  restaurant_id uuid references public.restaurants (id) on delete set null,
  branch_id     uuid,
  actor_user_id uuid,
  actor_type    public.actor_type not null default 'staff',
  action        text not null,
  entity_type   text not null,
  entity_id     text,
  before_data   jsonb,
  after_data    jsonb,
  metadata      jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now()
);
create index audit_logs_restaurant_idx on public.audit_logs (restaurant_id, created_at desc);
create trigger audit_logs_immutable before update or delete on public.audit_logs
  for each row execute function app.prevent_mutation();

-- -----------------------------------------------------------------------------
-- Authorization helpers (SECURITY DEFINER so RLS policies can consult
-- membership tables without recursive RLS evaluation).
-- -----------------------------------------------------------------------------
create or replace function app.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.platform_admins pa where pa.user_id = auth.uid());
$$;

-- True when the current user is an active member of an operating restaurant.
-- p_branch = null → "any branch of this restaurant".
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
  );
$$;

-- Core permission check. Branch-limited staff only pass for their branch rows.
-- Platform admins are deliberately NOT included: they get read access through
-- separate policy clauses and change tenant data only via audited platform RPCs.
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
  );
$$;

-- Effective plan limit for a restaurant (falls back to the most restrictive defaults).
create or replace function app.plan_limit(p_restaurant uuid, p_limit text)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (
      select case p_limit
        when 'max_branches' then p.max_branches
        when 'max_tables' then p.max_tables
        when 'max_staff' then p.max_staff
        when 'max_storage_mb' then p.max_storage_mb
      end
      from public.restaurant_subscriptions s
      join public.subscription_plans p on p.id = s.plan_id
      where s.restaurant_id = p_restaurant
        and s.status in ('trialing', 'active', 'past_due')
      order by s.created_at desc
      limit 1
    ),
    case p_limit when 'max_branches' then 1 when 'max_tables' then 5 when 'max_staff' then 3 else 100 end
  );
$$;

-- Generic plan-limit guard: attach with TG_ARGV[0] = limit name and optional
-- TG_ARGV[1] = extra SQL predicate (a trusted constant defined in migrations).
create or replace function app.enforce_plan_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit integer := app.plan_limit(new.restaurant_id, tg_argv[0]);
  v_extra text := coalesce(nullif(tg_argv[1], ''), 'true');
  v_count integer;
begin
  -- Serialize concurrent inserts for the same tenant so the limit cannot be raced.
  perform pg_advisory_xact_lock(hashtext(tg_table_name || ':' || new.restaurant_id::text));
  execute format('select count(*) from %I.%I where restaurant_id = $1 and (%s)', tg_table_schema, tg_table_name, v_extra)
    into v_count using new.restaurant_id;
  if v_count >= v_limit then
    raise exception 'Plan limit reached: % (limit %)', tg_argv[0], v_limit
      using errcode = 'P0402', hint = 'Upgrade the subscription plan to add more.';
  end if;
  return new;
end;
$$;

create trigger branches_plan_limit before insert on public.branches
  for each row execute function app.enforce_plan_limit('max_branches');
create trigger staff_plan_limit before insert on public.staff_memberships
  for each row execute function app.enforce_plan_limit('max_staff', 'status <> ''deactivated''');

-- Generic audit trigger. Records the acting user (auth.uid()) or the actor
-- forwarded by trusted server code through the `app.actor_id` GUC.
create or replace function app.audit_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := coalesce(auth.uid(), app.try_uuid(current_setting('app.actor_id', true)));
  v_row jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
begin
  insert into public.audit_logs (restaurant_id, branch_id, actor_user_id, actor_type, action, entity_type, entity_id, before_data, after_data)
  values (
    app.try_uuid(v_row ->> 'restaurant_id'),
    app.try_uuid(v_row ->> 'branch_id'),
    v_actor,
    case when v_actor is null then 'system'::public.actor_type else 'staff'::public.actor_type end,
    lower(tg_op),
    tg_table_name,
    coalesce(v_row ->> 'id', v_row ->> 'restaurant_id'),
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end
  );
  return coalesce(new, old);
end;
$$;

create trigger audit_restaurants after insert or update or delete on public.restaurants
  for each row execute function app.audit_row();
create trigger audit_restaurant_settings after update on public.restaurant_settings
  for each row execute function app.audit_row();
create trigger audit_staff_memberships after insert or update or delete on public.staff_memberships
  for each row execute function app.audit_row();
create trigger audit_branches after insert or update or delete on public.branches
  for each row execute function app.audit_row();

-- Owner role is immutable in shape: it cannot lose owner flag or be deleted
-- while memberships reference it.
create or replace function app.guard_role_changes()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and old.is_owner <> new.is_owner then
    raise exception 'The owner flag of a role cannot be changed' using errcode = 'P0001';
  end if;
  if tg_op = 'UPDATE' and old.is_system and old.restaurant_id is null and auth.uid() is not null and not app.is_platform_admin() then
    raise exception 'System role templates are read-only' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger roles_guard before update on public.roles
  for each row execute function app.guard_role_changes();

-- Profile row for every new auth user.
create or replace function app.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, nullif(new.raw_user_meta_data ->> 'full_name', ''))
  on conflict (id) do nothing;
  return new;
end;
$$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function app.handle_new_user();

-- -----------------------------------------------------------------------------
-- Reference data: permissions and system role templates.
-- (Required for the app to function — not demo data.)
-- -----------------------------------------------------------------------------
insert into public.permissions (key, module, description) values
  ('dashboard.view',            'dashboard',     'View the restaurant overview dashboard'),
  ('orders.view',               'orders',        'View live and historical orders'),
  ('orders.manage',             'orders',        'Create manual orders, add items, cancel orders'),
  ('kitchen.view',              'kitchen',       'Open the kitchen display system'),
  ('kitchen.update',            'kitchen',       'Accept, reject and progress kitchen tickets'),
  ('tables.view',               'tables',        'View tables and live occupancy'),
  ('tables.manage',             'tables',        'Create and edit tables, dining areas and QR codes'),
  ('tables.sessions',           'tables',        'Open, transfer, merge and close table sessions'),
  ('service.handle',            'service',       'Handle customer service requests'),
  ('menu.view',                 'menu',          'View menu configuration'),
  ('menu.manage',               'menu',          'Create and edit menu items, categories and media'),
  ('menu.publish',              'menu',          'Publish menu changes to customers'),
  ('menu.availability',         'menu',          'Pause or resume item availability'),
  ('billing.view',              'billing',       'View invoices and payments'),
  ('billing.manage',            'billing',       'Generate invoices and record payments'),
  ('billing.discount',          'billing',       'Apply discounts within configured limits'),
  ('billing.approve_discount',  'billing',       'Approve manager-level discounts and complimentary items'),
  ('billing.refund',            'billing',       'Issue refunds'),
  ('cash.manage',               'billing',       'Open and close cash registers, settle shifts'),
  ('reservations.view',         'reservations',  'View reservations'),
  ('reservations.manage',       'reservations',  'Create and edit reservations'),
  ('inventory.view',            'inventory',     'View stock levels and movements'),
  ('inventory.manage',          'inventory',     'Adjust stock, record wastage, manage ingredients and recipes'),
  ('purchasing.manage',         'inventory',     'Manage suppliers, purchase orders and goods receipts'),
  ('customers.view',            'customers',     'View customer profiles'),
  ('customers.manage',          'customers',     'Edit customers, loyalty and coupons'),
  ('staff.view',                'staff',         'View staff members and shifts'),
  ('staff.manage',              'staff',         'Invite, edit and deactivate staff'),
  ('roles.manage',              'staff',         'Customize role permissions'),
  ('branches.manage',           'settings',      'Create and edit branches'),
  ('settings.manage',           'settings',      'Edit restaurant settings and branding'),
  ('analytics.view',            'analytics',     'View analytics dashboards'),
  ('reports.export',            'analytics',     'Export reports'),
  ('feedback.view',             'customers',     'View customer feedback'),
  ('audit.view',                'settings',      'View the audit log');

insert into public.roles (restaurant_id, key, name, description, is_system, is_owner) values
  (null, 'owner',            'Restaurant Owner',         'Full control of the restaurant account', true, true),
  (null, 'admin',            'Restaurant Administrator', 'Manages day-to-day configuration of the restaurant', true, false),
  (null, 'branch_manager',   'Branch Manager',           'Runs a single branch', true, false),
  (null, 'kitchen_manager',  'Kitchen Manager',          'Leads the kitchen and controls item availability', true, false),
  (null, 'kitchen_staff',    'Kitchen Staff',            'Prepares orders on the kitchen display', true, false),
  (null, 'waiter',           'Waiter',                   'Serves tables and handles service requests', true, false),
  (null, 'cashier',          'Cashier',                  'Bills tables and records payments', true, false),
  (null, 'inventory_manager','Inventory Manager',        'Manages stock, suppliers and purchasing', true, false),
  (null, 'accountant',       'Accountant',               'Read access to financial records and reports', true, false);

insert into public.role_permissions (role_id, permission_key)
select r.id, p.key
from public.roles r
join public.permissions p on (
  (r.key = 'admin' and p.key not in ('roles.manage'))
  or (r.key = 'branch_manager' and p.key in (
    'dashboard.view','orders.view','orders.manage','kitchen.view','kitchen.update','tables.view','tables.manage',
    'tables.sessions','service.handle','menu.view','menu.availability','billing.view','billing.manage',
    'billing.discount','billing.approve_discount','billing.refund','cash.manage','reservations.view',
    'reservations.manage','inventory.view','inventory.manage','customers.view','staff.view','analytics.view',
    'reports.export','feedback.view'))
  or (r.key = 'kitchen_manager' and p.key in (
    'orders.view','kitchen.view','kitchen.update','menu.view','menu.availability','inventory.view','tables.view'))
  or (r.key = 'kitchen_staff' and p.key in ('orders.view','kitchen.view','kitchen.update','menu.view'))
  or (r.key = 'waiter' and p.key in (
    'orders.view','orders.manage','tables.view','tables.sessions','service.handle','menu.view','reservations.view'))
  or (r.key = 'cashier' and p.key in (
    'orders.view','orders.manage','tables.view','tables.sessions','menu.view','billing.view','billing.manage',
    'billing.discount','cash.manage','customers.view','customers.manage'))
  or (r.key = 'inventory_manager' and p.key in (
    'menu.view','inventory.view','inventory.manage','purchasing.manage','analytics.view'))
  or (r.key = 'accountant' and p.key in (
    'dashboard.view','orders.view','billing.view','inventory.view','analytics.view','reports.export','audit.view'))
)
where r.restaurant_id is null and r.is_system and not r.is_owner;
