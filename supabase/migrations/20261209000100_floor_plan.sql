-- =============================================================================
-- 2D floor plan per branch.
--
-- Tables keep their place on the plan in the existing pos_x / pos_y columns
-- (top-left corner, in plan units) plus a shape and rotation. Everything else on
-- the plan (kitchen, entrance, cashier counter, bar, restrooms, walls, windows,
-- ...) is a floor_plan_elements row. The plan is a 1200 x 800 unit canvas.
-- Same access as tables: tables.view to see it, tables.manage to change it.
-- =============================================================================

alter table public.restaurant_tables
  add column shape text not null default 'square' check (shape in ('square', 'round', 'rectangle')),
  add column rotation smallint not null default 0 check (rotation between 0 and 359),
  add constraint restaurant_tables_pos_range check (
    (pos_x is null) = (pos_y is null)
    and (pos_x is null or (pos_x between 0 and 1200 and pos_y between 0 and 800))
  );

create table public.floor_plan_elements (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  branch_id     uuid not null,
  kind          text not null check (kind in (
                  'kitchen', 'entrance', 'exit', 'cashier', 'bar', 'restroom', 'waiter_station',
                  'storage', 'stairs', 'wall', 'window', 'plant', 'label')),
  label         text check (label is null or length(btrim(label)) between 1 and 40),
  x             numeric(7,2) not null check (x between 0 and 1200),
  y             numeric(7,2) not null check (y between 0 and 800),
  width         numeric(7,2) not null check (width between 4 and 1200),
  height        numeric(7,2) not null check (height between 4 and 800),
  rotation      smallint not null default 0 check (rotation between 0 and 359),
  sort_order    integer not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  foreign key (branch_id, restaurant_id) references public.branches (id, restaurant_id) on delete cascade
);
create index floor_plan_elements_branch_idx on public.floor_plan_elements (branch_id, sort_order);
select app.attach_updated_at('public.floor_plan_elements');

alter table public.floor_plan_elements enable row level security;
select app.define_tenant_policies('floor_plan_elements', 'tables.view', 'tables.manage');
grant select, insert, update, delete on public.floor_plan_elements to authenticated, service_role;
