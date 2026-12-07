-- =============================================================================
-- DineOS · 0004 · Menu: stations, taxes, menus, categories, items, variants,
-- add-ons, allergens, media and 3D assets
-- All prices are integer minor units (paise, cents …) in the restaurant currency.
-- =============================================================================

create table public.kitchen_stations (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  branch_id     uuid, -- null = available in every branch
  name          text not null check (length(trim(name)) between 1 and 60),
  code          text not null check (code ~ '^[a-z0-9_]{2,30}$'),
  color         text check (color ~ '^#[0-9a-fA-F]{6}$'),
  sort_order    integer not null default 0,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  foreign key (branch_id, restaurant_id) references public.branches (id, restaurant_id) on delete cascade,
  unique (id, restaurant_id)
);
create unique index kitchen_stations_code_key
  on public.kitchen_stations (restaurant_id, coalesce(branch_id, '00000000-0000-0000-0000-000000000000'::uuid), code);
select app.attach_updated_at('public.kitchen_stations');

-- Tax rule with optional components, e.g. Indian GST 5% = CGST 2.5% + SGST 2.5%.
-- Rates are basis points (1% = 100 bps).
create table public.tax_rules (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  name          text not null,
  rate_bps      integer not null check (rate_bps between 0 and 10000),
  components    jsonb not null default '[]'::jsonb, -- [{"name":"CGST","rate_bps":250},...]
  hsn_sac_code  text,
  is_default    boolean not null default false,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (id, restaurant_id),
  check (jsonb_typeof(components) = 'array')
);
create unique index tax_rules_default_key on public.tax_rules (restaurant_id) where is_default;
select app.attach_updated_at('public.tax_rules');

-- Time-based menus (breakfast / lunch / dinner / seasonal).
create table public.menus (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  name          text not null check (length(trim(name)) between 1 and 80),
  description   text,
  days_of_week  smallint[] not null default array[0,1,2,3,4,5,6]::smallint[], -- 0 = Sunday
  available_from time,
  available_to   time,
  valid_from    date,
  valid_to      date,
  sort_order    integer not null default 0,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (id, restaurant_id),
  check (valid_to is null or valid_from is null or valid_to >= valid_from),
  check (days_of_week <@ array[0,1,2,3,4,5,6]::smallint[])
);
select app.attach_updated_at('public.menus');

create table public.menu_categories (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  parent_id     uuid,
  name          text not null check (length(trim(name)) between 1 and 80),
  description   text,
  image_path    text,
  translations  jsonb not null default '{}'::jsonb, -- {"hi":{"name":"…","description":"…"}}
  sort_order    integer not null default 0,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (id, restaurant_id),
  foreign key (parent_id, restaurant_id) references public.menu_categories (id, restaurant_id) on delete cascade,
  check (parent_id is null or parent_id <> id)
);
create index menu_categories_restaurant_idx on public.menu_categories (restaurant_id, sort_order);
select app.attach_updated_at('public.menu_categories');

-- Category ↔ menu assignment. A category without assignments is always available.
create table public.menu_category_assignments (
  menu_id       uuid not null,
  category_id   uuid not null,
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  primary key (menu_id, category_id),
  foreign key (menu_id, restaurant_id) references public.menus (id, restaurant_id) on delete cascade,
  foreign key (category_id, restaurant_id) references public.menu_categories (id, restaurant_id) on delete cascade
);

create table public.allergens (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid references public.restaurants (id) on delete cascade, -- null = standard list
  code          text not null check (code ~ '^[a-z_]{2,30}$'),
  name          text not null,
  created_at    timestamptz not null default now()
);
create unique index allergens_scope_key
  on public.allergens (coalesce(restaurant_id, '00000000-0000-0000-0000-000000000000'::uuid), code);

create table public.menu_items (
  id                    uuid primary key default gen_random_uuid(),
  restaurant_id         uuid not null references public.restaurants (id) on delete cascade,
  category_id           uuid not null,
  station_id            uuid,
  tax_rule_id           uuid,
  name                  text not null check (length(trim(name)) between 1 and 120),
  slug                  text not null check (slug ~ '^[a-z0-9-]{1,140}$'),
  description           text check (length(description) <= 2000),
  ingredients_text      text check (length(ingredients_text) <= 2000),
  price_minor           bigint not null check (price_minor >= 0),
  compare_at_price_minor bigint check (compare_at_price_minor is null or compare_at_price_minor > price_minor),
  diet_type             public.diet_type not null default 'veg',
  is_vegan              boolean not null default false,
  is_gluten_free        boolean not null default false,
  spice_level           smallint not null default 0 check (spice_level between 0 and 3),
  prep_time_minutes     smallint check (prep_time_minutes between 1 and 240),
  portion_label         text check (length(portion_label) <= 60),
  calories_kcal         integer check (calories_kcal between 0 and 10000),
  max_quantity_per_order smallint not null default 20 check (max_quantity_per_order between 1 and 999),
  allow_special_instructions boolean not null default true,
  is_popular            boolean not null default false,
  is_chef_recommended   boolean not null default false,
  is_bestseller         boolean not null default false,
  is_available          boolean not null default true,  -- sold-out toggle (restaurant-wide)
  status                public.publish_status not null default 'draft',
  pending_changes       jsonb, -- unpublished edits to a published item (draft layer)
  translations          jsonb not null default '{}'::jsonb,
  sort_order            integer not null default 0,
  published_at          timestamptz,
  archived_at           timestamptz,
  created_by            uuid references auth.users (id),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (id, restaurant_id),
  foreign key (category_id, restaurant_id) references public.menu_categories (id, restaurant_id),
  foreign key (station_id, restaurant_id) references public.kitchen_stations (id, restaurant_id) on delete set null (station_id),
  foreign key (tax_rule_id, restaurant_id) references public.tax_rules (id, restaurant_id) on delete set null (tax_rule_id)
);
create unique index menu_items_slug_key on public.menu_items (restaurant_id, slug);
create index menu_items_category_idx on public.menu_items (category_id, sort_order) where status = 'published';
create index menu_items_restaurant_status_idx on public.menu_items (restaurant_id, status);
select app.attach_updated_at('public.menu_items');
create trigger audit_menu_items after insert or update or delete on public.menu_items
  for each row execute function app.audit_row();

-- Branch-level availability and price overrides.
create table public.menu_item_branch_overrides (
  item_id       uuid not null,
  branch_id     uuid not null,
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  is_available  boolean,
  price_minor   bigint check (price_minor >= 0),
  updated_at    timestamptz not null default now(),
  updated_by    uuid references auth.users (id),
  primary key (item_id, branch_id),
  foreign key (item_id, restaurant_id) references public.menu_items (id, restaurant_id) on delete cascade,
  foreign key (branch_id, restaurant_id) references public.branches (id, restaurant_id) on delete cascade
);
select app.attach_updated_at('public.menu_item_branch_overrides');

create table public.menu_item_allergens (
  item_id       uuid not null,
  allergen_id   uuid not null references public.allergens (id) on delete cascade,
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  primary key (item_id, allergen_id),
  foreign key (item_id, restaurant_id) references public.menu_items (id, restaurant_id) on delete cascade
);

-- Portion / size variants. price_minor is the absolute price for the variant.
create table public.menu_item_variants (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  item_id       uuid not null,
  name          text not null check (length(trim(name)) between 1 and 60),
  price_minor   bigint not null check (price_minor >= 0),
  is_default    boolean not null default false,
  is_active     boolean not null default true,
  sort_order    integer not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (id, restaurant_id),
  foreign key (item_id, restaurant_id) references public.menu_items (id, restaurant_id) on delete cascade
);
create unique index menu_item_variants_default_key on public.menu_item_variants (item_id) where is_default;
select app.attach_updated_at('public.menu_item_variants');

-- Option groups: add-ons (extras), choices (e.g. spice level), removals.
create table public.addon_groups (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  name          text not null check (length(trim(name)) between 1 and 80),
  kind          public.addon_group_kind not null default 'addon',
  min_select    smallint not null default 0 check (min_select >= 0),
  max_select    smallint check (max_select is null or max_select >= 1),
  translations  jsonb not null default '{}'::jsonb,
  sort_order    integer not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (id, restaurant_id),
  check (max_select is null or max_select >= min_select)
);
select app.attach_updated_at('public.addon_groups');

create table public.addons (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  group_id      uuid not null,
  name          text not null check (length(trim(name)) between 1 and 80),
  price_minor   bigint not null default 0 check (price_minor >= 0),
  is_default    boolean not null default false,
  is_available  boolean not null default true,
  translations  jsonb not null default '{}'::jsonb,
  sort_order    integer not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (id, restaurant_id),
  foreign key (group_id, restaurant_id) references public.addon_groups (id, restaurant_id) on delete cascade
);
select app.attach_updated_at('public.addons');

create table public.menu_item_addon_groups (
  item_id       uuid not null,
  group_id      uuid not null,
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  sort_order    integer not null default 0,
  primary key (item_id, group_id),
  foreign key (item_id, restaurant_id) references public.menu_items (id, restaurant_id) on delete cascade,
  foreign key (group_id, restaurant_id) references public.addon_groups (id, restaurant_id) on delete cascade
);

create table public.food_media (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  item_id       uuid not null,
  storage_path  text not null,
  alt_text      text check (length(alt_text) <= 200),
  width         integer check (width > 0),
  height        integer check (height > 0),
  blur_data_url text check (length(blur_data_url) <= 2000),
  is_primary    boolean not null default false,
  sort_order    integer not null default 0,
  created_by    uuid references auth.users (id),
  created_at    timestamptz not null default now(),
  foreign key (item_id, restaurant_id) references public.menu_items (id, restaurant_id) on delete cascade,
  -- Object paths are always namespaced by restaurant id (storage isolation).
  check (storage_path like restaurant_id::text || '/%')
);
create unique index food_media_primary_key on public.food_media (item_id) where is_primary;

-- Real 3D assets only. A dish shows "View in 3D" only when a ready, enabled,
-- published GLB/GLTF asset exists.
create table public.food_3d_assets (
  id              uuid primary key default gen_random_uuid(),
  restaurant_id   uuid not null references public.restaurants (id) on delete cascade,
  item_id         uuid not null,
  kind            public.asset_kind not null,
  storage_path    text not null,
  poster_path     text,
  file_size_bytes bigint check (file_size_bytes > 0),
  status          public.asset_status not null default 'ready',
  is_enabled      boolean not null default false,
  is_published    boolean not null default false,
  ar_enabled      boolean not null default true,
  scale           numeric(6,3) not null default 1 check (scale > 0 and scale <= 100),
  rotation_x_deg  numeric(6,2) not null default 0,
  rotation_y_deg  numeric(6,2) not null default 0,
  rotation_z_deg  numeric(6,2) not null default 0,
  is_dev_asset    boolean not null default false, -- licensed placeholder used in development
  license_note    text,
  uploaded_by     uuid references auth.users (id),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  foreign key (item_id, restaurant_id) references public.menu_items (id, restaurant_id) on delete cascade,
  check (storage_path like restaurant_id::text || '/%')
);
create unique index food_3d_assets_kind_key on public.food_3d_assets (item_id, kind);
select app.attach_updated_at('public.food_3d_assets');

-- Standard allergen list (EU 14 + common Indian labelling needs). Reference data.
insert into public.allergens (restaurant_id, code, name) values
  (null, 'gluten', 'Cereals containing gluten'),
  (null, 'crustaceans', 'Crustaceans'),
  (null, 'eggs', 'Eggs'),
  (null, 'fish', 'Fish'),
  (null, 'peanuts', 'Peanuts'),
  (null, 'soybeans', 'Soybeans'),
  (null, 'milk', 'Milk'),
  (null, 'tree_nuts', 'Tree nuts'),
  (null, 'celery', 'Celery'),
  (null, 'mustard', 'Mustard'),
  (null, 'sesame', 'Sesame'),
  (null, 'sulphites', 'Sulphur dioxide and sulphites'),
  (null, 'lupin', 'Lupin'),
  (null, 'molluscs', 'Molluscs');
