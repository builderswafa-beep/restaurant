-- =============================================================================
-- DineOS · 0007 · Inventory: ingredients, stock levels, immutable stock ledger,
-- recipes, suppliers, purchasing, goods receipts, transfers, expiry batches
-- Quantities are numeric(18,4) in the ingredient's base unit (g, ml, pcs).
-- Unit costs are numeric minor units per base unit (fractional paise allowed).
-- =============================================================================

create table public.ingredients (
  id                uuid primary key default gen_random_uuid(),
  restaurant_id     uuid not null references public.restaurants (id) on delete cascade,
  name              text not null check (length(trim(name)) between 1 and 120),
  sku               text,
  category          text,
  base_unit         text not null check (base_unit in ('g', 'ml', 'pcs')),
  cost_per_unit_minor numeric(18,6) not null default 0 check (cost_per_unit_minor >= 0),
  reorder_level     numeric(18,4) not null default 0 check (reorder_level >= 0),
  shelf_life_days   integer check (shelf_life_days > 0),
  is_active         boolean not null default true,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (id, restaurant_id)
);
create unique index ingredients_name_key on public.ingredients (restaurant_id, lower(name));
create unique index ingredients_sku_key on public.ingredients (restaurant_id, sku) where sku is not null;
select app.attach_updated_at('public.ingredients');

-- Current stock per branch. Maintained exclusively by the stock_movements trigger.
create table public.inventory_levels (
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  branch_id     uuid not null,
  ingredient_id uuid not null,
  quantity      numeric(18,4) not null default 0,
  updated_at    timestamptz not null default now(),
  primary key (branch_id, ingredient_id),
  foreign key (branch_id, restaurant_id) references public.branches (id, restaurant_id) on delete cascade,
  foreign key (ingredient_id, restaurant_id) references public.ingredients (id, restaurant_id) on delete cascade
);

create table public.suppliers (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  name          text not null check (length(trim(name)) between 1 and 120),
  contact_name  text,
  phone         text,
  email         text,
  tax_id        text,
  address       text,
  payment_terms text,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (id, restaurant_id)
);
select app.attach_updated_at('public.suppliers');

create table public.purchase_orders (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  branch_id     uuid not null,
  supplier_id   uuid not null,
  po_number     text not null,
  status        public.purchase_order_status not null default 'draft',
  expected_on   date,
  notes         text,
  total_minor   bigint not null default 0 check (total_minor >= 0),
  created_by    uuid references auth.users (id),
  sent_at       timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (id, restaurant_id),
  unique (restaurant_id, po_number),
  foreign key (branch_id, restaurant_id) references public.branches (id, restaurant_id),
  foreign key (supplier_id, restaurant_id) references public.suppliers (id, restaurant_id)
);
select app.attach_updated_at('public.purchase_orders');

create table public.purchase_order_items (
  id                uuid primary key default gen_random_uuid(),
  restaurant_id     uuid not null references public.restaurants (id) on delete cascade,
  purchase_order_id uuid not null,
  ingredient_id     uuid not null,
  quantity_ordered  numeric(18,4) not null check (quantity_ordered > 0),
  quantity_received numeric(18,4) not null default 0 check (quantity_received >= 0),
  unit_cost_minor   numeric(18,6) not null default 0 check (unit_cost_minor >= 0),
  foreign key (purchase_order_id, restaurant_id) references public.purchase_orders (id, restaurant_id) on delete cascade,
  foreign key (ingredient_id, restaurant_id) references public.ingredients (id, restaurant_id)
);

create table public.goods_receipts (
  id                uuid primary key default gen_random_uuid(),
  restaurant_id     uuid not null references public.restaurants (id) on delete cascade,
  branch_id         uuid not null,
  purchase_order_id uuid,
  supplier_id       uuid,
  supplier_invoice_ref text,
  received_by       uuid references auth.users (id),
  received_at       timestamptz not null default now(),
  notes             text,
  unique (id, restaurant_id),
  foreign key (branch_id, restaurant_id) references public.branches (id, restaurant_id),
  foreign key (purchase_order_id, restaurant_id) references public.purchase_orders (id, restaurant_id),
  foreign key (supplier_id, restaurant_id) references public.suppliers (id, restaurant_id)
);

-- Batches enable expiry tracking (FEFO). Quantity remaining is informational;
-- authoritative stock is inventory_levels.
create table public.stock_batches (
  id                  uuid primary key default gen_random_uuid(),
  restaurant_id       uuid not null references public.restaurants (id) on delete cascade,
  branch_id           uuid not null,
  ingredient_id       uuid not null,
  goods_receipt_id    uuid,
  quantity_received   numeric(18,4) not null check (quantity_received > 0),
  quantity_remaining  numeric(18,4) not null check (quantity_remaining >= 0),
  unit_cost_minor     numeric(18,6) not null default 0,
  expires_on          date,
  received_at         timestamptz not null default now(),
  foreign key (branch_id, restaurant_id) references public.branches (id, restaurant_id),
  foreign key (ingredient_id, restaurant_id) references public.ingredients (id, restaurant_id),
  foreign key (goods_receipt_id, restaurant_id) references public.goods_receipts (id, restaurant_id)
);
create index stock_batches_expiry_idx on public.stock_batches (branch_id, expires_on) where quantity_remaining > 0;

create table public.stock_transfers (
  id              uuid primary key default gen_random_uuid(),
  restaurant_id   uuid not null references public.restaurants (id) on delete cascade,
  from_branch_id  uuid not null,
  to_branch_id    uuid not null,
  status          public.stock_transfer_status not null default 'draft',
  notes           text,
  created_by      uuid references auth.users (id),
  dispatched_at   timestamptz,
  received_by     uuid references auth.users (id),
  received_at     timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (id, restaurant_id),
  foreign key (from_branch_id, restaurant_id) references public.branches (id, restaurant_id),
  foreign key (to_branch_id, restaurant_id) references public.branches (id, restaurant_id),
  check (from_branch_id <> to_branch_id)
);
select app.attach_updated_at('public.stock_transfers');

create table public.stock_transfer_items (
  id                uuid primary key default gen_random_uuid(),
  restaurant_id     uuid not null references public.restaurants (id) on delete cascade,
  stock_transfer_id uuid not null,
  ingredient_id     uuid not null,
  quantity          numeric(18,4) not null check (quantity > 0),
  foreign key (stock_transfer_id, restaurant_id) references public.stock_transfers (id, restaurant_id) on delete cascade,
  foreign key (ingredient_id, restaurant_id) references public.ingredients (id, restaurant_id)
);

-- Immutable stock ledger. dedupe_key makes every automated movement idempotent,
-- e.g. 'consume:<order_item_id>' / 'reverse:<order_item_id>'.
create table public.stock_movements (
  id              bigint generated always as identity primary key,
  restaurant_id   uuid not null references public.restaurants (id) on delete cascade,
  branch_id       uuid not null,
  ingredient_id   uuid not null,
  movement_type   public.stock_movement_type not null,
  quantity        numeric(18,4) not null check (quantity <> 0), -- signed, base unit
  unit_cost_minor numeric(18,6),
  reference_type  text,
  reference_id    uuid,
  dedupe_key      text unique,
  reason          text,
  created_by      uuid references auth.users (id),
  created_at      timestamptz not null default now(),
  foreign key (branch_id, restaurant_id) references public.branches (id, restaurant_id),
  foreign key (ingredient_id, restaurant_id) references public.ingredients (id, restaurant_id),
  check (
    (movement_type in ('opening', 'purchase_receipt', 'sale_reversal', 'transfer_in') and quantity > 0)
    or (movement_type in ('sale_consumption', 'wastage', 'transfer_out') and quantity < 0)
    or movement_type = 'adjustment'
  )
);
create index stock_movements_ingredient_idx on public.stock_movements (branch_id, ingredient_id, created_at desc);
create trigger stock_movements_immutable before update or delete on public.stock_movements
  for each row execute function app.prevent_mutation();

create or replace function app.apply_stock_movement()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.inventory_levels (restaurant_id, branch_id, ingredient_id, quantity, updated_at)
  values (new.restaurant_id, new.branch_id, new.ingredient_id, new.quantity, now())
  on conflict (branch_id, ingredient_id)
  do update set quantity = public.inventory_levels.quantity + excluded.quantity, updated_at = now();
  return new;
end;
$$;
create trigger stock_movements_apply after insert on public.stock_movements
  for each row execute function app.apply_stock_movement();

create table public.recipes (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  menu_item_id  uuid not null,
  variant_id    uuid,
  notes         text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (id, restaurant_id),
  foreign key (menu_item_id, restaurant_id) references public.menu_items (id, restaurant_id) on delete cascade,
  foreign key (variant_id, restaurant_id) references public.menu_item_variants (id, restaurant_id) on delete cascade
);
create unique index recipes_item_variant_key
  on public.recipes (menu_item_id, coalesce(variant_id, '00000000-0000-0000-0000-000000000000'::uuid));
select app.attach_updated_at('public.recipes');

create table public.recipe_ingredients (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  recipe_id     uuid not null,
  ingredient_id uuid not null,
  quantity      numeric(18,4) not null check (quantity > 0), -- base unit per one portion
  waste_bps     integer not null default 0 check (waste_bps between 0 and 5000),
  foreign key (recipe_id, restaurant_id) references public.recipes (id, restaurant_id) on delete cascade,
  foreign key (ingredient_id, restaurant_id) references public.ingredients (id, restaurant_id),
  unique (recipe_id, ingredient_id)
);
