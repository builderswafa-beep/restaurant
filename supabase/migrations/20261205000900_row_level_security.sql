-- =============================================================================
-- DineOS · 0009 · Row Level Security
--
-- Model
--   • anon: no direct table access at all. Customers (QR diners) never talk to
--     the database directly; they go through Next.js route handlers that
--     validate the table session and use narrowly-scoped SECURITY DEFINER RPCs.
--   • authenticated staff: access governed by app.has_permission(restaurant,
--     permission, branch). Branch-limited staff only see rows of their branch.
--   • platform admins: read access across tenants for support; tenant writes
--     only through dedicated platform functions.
--   • service_role: bypasses RLS (server-only, never shipped to the browser).
--   • Financial / order mutations: no direct write policies. They are performed
--     by RPCs that validate state transitions inside a transaction.
-- =============================================================================

-- Defense in depth: anon gets nothing in public, now and for future tables.
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on sequences from anon;

-- Enable RLS on every table in public.
do $$
declare r record;
begin
  for r in select tablename from pg_tables where schemaname = 'public' loop
    -- Not FORCE: SECURITY DEFINER helpers owned by the migration role must be
    -- able to read membership tables without recursive policy evaluation.
    execute format('alter table public.%I enable row level security', r.tablename);
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- Policy generator for the common tenant pattern.
--   p_read / p_write: permission keys (p_write null → read-only table)
--   p_branch_col: column holding the branch id, or null for restaurant-wide rows
--   p_parent_exists: optional extra predicate (e.g. parent row visible)
-- -----------------------------------------------------------------------------
create or replace function app.define_tenant_policies(
  p_table text,
  p_read text,
  p_write text,
  p_branch_col text default 'branch_id',
  p_parent_exists text default null
)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_branch text := coalesce(quote_ident(p_branch_col), 'null');
  v_read text;
  v_write text;
begin
  v_read := format('app.has_permission(restaurant_id, %L, %s)', p_read, v_branch);
  if p_parent_exists is not null then
    v_read := format('(%s and %s)', v_read, p_parent_exists);
  end if;

  execute format(
    'create policy %I on public.%I for select to authenticated using (%s or app.is_platform_admin())',
    p_table || '_select', p_table, v_read
  );

  if p_write is not null then
    v_write := format('app.has_permission(restaurant_id, %L, %s)', p_write, v_branch);
    if p_parent_exists is not null then
      v_write := format('(%s and %s)', v_write, p_parent_exists);
    end if;
    execute format('create policy %I on public.%I for insert to authenticated with check (%s)', p_table || '_insert', p_table, v_write);
    execute format('create policy %I on public.%I for update to authenticated using (%s) with check (%s)', p_table || '_update', p_table, v_write, v_write);
    execute format('create policy %I on public.%I for delete to authenticated using (%s)', p_table || '_delete', p_table, v_write);
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- Platform-level tables
-- -----------------------------------------------------------------------------
create policy platform_admins_select on public.platform_admins for select to authenticated
  using (user_id = auth.uid() or app.is_platform_admin());

create policy subscription_plans_select on public.subscription_plans for select to authenticated
  using ((is_active and is_public) or app.is_platform_admin()
         or exists (select 1 from public.restaurant_subscriptions s
                    where s.plan_id = subscription_plans.id and app.is_member(s.restaurant_id)));
create policy subscription_plans_write on public.subscription_plans for all to authenticated
  using (app.is_platform_admin()) with check (app.is_platform_admin());

create policy feature_flags_select on public.feature_flags for select to authenticated
  using (restaurant_id is null or app.is_member(restaurant_id) or app.is_platform_admin());
create policy feature_flags_write on public.feature_flags for all to authenticated
  using (app.is_platform_admin()) with check (app.is_platform_admin());

create policy platform_announcements_select on public.platform_announcements for select to authenticated
  using ((starts_at <= now() and (ends_at is null or ends_at > now())) or app.is_platform_admin());
create policy platform_announcements_write on public.platform_announcements for all to authenticated
  using (app.is_platform_admin()) with check (app.is_platform_admin());

create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or app.is_platform_admin());
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

create policy permissions_select on public.permissions for select to authenticated using (true);

-- -----------------------------------------------------------------------------
-- Restaurants, settings, subscriptions, branches
-- -----------------------------------------------------------------------------
create policy restaurants_select on public.restaurants for select to authenticated
  using (app.is_member(id) or owner_user_id = auth.uid() or app.is_platform_admin());
create policy restaurants_update on public.restaurants for update to authenticated
  using (app.has_permission(id, 'settings.manage'))
  with check (app.has_permission(id, 'settings.manage'));

-- Tenant admins must not be able to change their own status / ownership.
create or replace function app.guard_restaurant_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is not null and not app.is_platform_admin() then
    if new.status is distinct from old.status
       or new.owner_user_id is distinct from old.owner_user_id
       or new.suspended_at is distinct from old.suspended_at
       or new.custom_domain is distinct from old.custom_domain then
      raise exception 'Only platform administrators can change status, ownership or domains'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
create trigger restaurants_guard before update on public.restaurants
  for each row execute function app.guard_restaurant_update();

create policy restaurant_settings_select on public.restaurant_settings for select to authenticated
  using (app.is_member(restaurant_id) or app.is_platform_admin());
create policy restaurant_settings_update on public.restaurant_settings for update to authenticated
  using (app.has_permission(restaurant_id, 'settings.manage'))
  with check (app.has_permission(restaurant_id, 'settings.manage'));

create policy restaurant_subscriptions_select on public.restaurant_subscriptions for select to authenticated
  using (app.has_permission(restaurant_id, 'settings.manage') or app.is_platform_admin());
create policy restaurant_subscriptions_write on public.restaurant_subscriptions for all to authenticated
  using (app.is_platform_admin()) with check (app.is_platform_admin());

create policy branches_select on public.branches for select to authenticated
  using (app.is_member(restaurant_id, id) or app.is_platform_admin());
create policy branches_insert on public.branches for insert to authenticated
  with check (app.has_permission(restaurant_id, 'branches.manage'));
create policy branches_update on public.branches for update to authenticated
  using (app.has_permission(restaurant_id, 'branches.manage', id))
  with check (app.has_permission(restaurant_id, 'branches.manage', id));
create policy branches_delete on public.branches for delete to authenticated
  using (app.has_permission(restaurant_id, 'branches.manage'));

-- -----------------------------------------------------------------------------
-- Roles, permissions, memberships
-- -----------------------------------------------------------------------------
create policy roles_select on public.roles for select to authenticated
  using (restaurant_id is null or app.is_member(restaurant_id) or app.is_platform_admin());
create policy roles_insert on public.roles for insert to authenticated
  with check (restaurant_id is not null and not is_owner and app.has_permission(restaurant_id, 'roles.manage'));
create policy roles_update on public.roles for update to authenticated
  using (restaurant_id is not null and app.has_permission(restaurant_id, 'roles.manage'))
  with check (restaurant_id is not null and app.has_permission(restaurant_id, 'roles.manage'));
create policy roles_delete on public.roles for delete to authenticated
  using (restaurant_id is not null and not is_owner and app.has_permission(restaurant_id, 'roles.manage'));

create policy role_permissions_select on public.role_permissions for select to authenticated
  using (exists (select 1 from public.roles r where r.id = role_id));
create policy role_permissions_write on public.role_permissions for all to authenticated
  using (exists (select 1 from public.roles r where r.id = role_id and r.restaurant_id is not null
                 and not r.is_owner and app.has_permission(r.restaurant_id, 'roles.manage')))
  with check (exists (select 1 from public.roles r where r.id = role_id and r.restaurant_id is not null
                 and not r.is_owner and app.has_permission(r.restaurant_id, 'roles.manage')));

create policy staff_memberships_select on public.staff_memberships for select to authenticated
  using (user_id = auth.uid() or app.has_permission(restaurant_id, 'staff.view', branch_id) or app.is_platform_admin());
create policy staff_memberships_insert on public.staff_memberships for insert to authenticated
  with check (app.has_permission(restaurant_id, 'staff.manage', branch_id));
create policy staff_memberships_update on public.staff_memberships for update to authenticated
  using (app.has_permission(restaurant_id, 'staff.manage', branch_id))
  with check (app.has_permission(restaurant_id, 'staff.manage', branch_id));
create policy staff_memberships_delete on public.staff_memberships for delete to authenticated
  using (app.has_permission(restaurant_id, 'staff.manage', branch_id));

-- Privilege-escalation guard: only owners may grant/alter owner memberships,
-- nobody may change their own role/branch/status, and branch-limited managers
-- cannot create restaurant-wide (branch_id null) memberships.
create or replace function app.guard_membership_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_is_owner boolean;
  v_target_owner boolean;
  v_caller_branch_limited boolean;
begin
  if v_uid is null or app.is_platform_admin() then
    return coalesce(new, old); -- trusted server / migration / platform context
  end if;

  -- The account owner recorded on the restaurant counts as owner even before
  -- their owner membership exists (needed during onboarding).
  select exists (
    select 1 from public.restaurants r
    where r.id = coalesce(new.restaurant_id, old.restaurant_id) and r.owner_user_id = v_uid
  ) or exists (
    select 1 from public.staff_memberships m join public.roles r on r.id = m.role_id
    where m.user_id = v_uid and m.restaurant_id = coalesce(new.restaurant_id, old.restaurant_id)
      and m.status = 'active' and r.is_owner
  ) into v_is_owner;

  select coalesce(bool_or(r.is_owner), false) into v_target_owner
  from public.roles r
  where r.id in (coalesce(new.role_id, old.role_id), old.role_id);

  if v_target_owner and not v_is_owner then
    raise exception 'Only the restaurant owner can manage owner memberships' using errcode = '42501';
  end if;

  if tg_op <> 'INSERT' and old.user_id = v_uid then
    raise exception 'You cannot change your own membership' using errcode = '42501';
  end if;

  if tg_op <> 'DELETE' and new.branch_id is null and not v_is_owner then
    select not exists (
      select 1 from public.staff_memberships m
      where m.user_id = v_uid and m.restaurant_id = new.restaurant_id
        and m.status = 'active' and m.branch_id is null
    ) into v_caller_branch_limited;
    if v_caller_branch_limited then
      raise exception 'Branch-limited managers can only assign staff to their branch' using errcode = '42501';
    end if;
  end if;

  return coalesce(new, old);
end;
$$;
create trigger staff_memberships_guard before insert or update or delete on public.staff_memberships
  for each row execute function app.guard_membership_change();

create policy audit_logs_select on public.audit_logs for select to authenticated
  using ((restaurant_id is not null and app.has_permission(restaurant_id, 'audit.view')) or app.is_platform_admin());

-- -----------------------------------------------------------------------------
-- Tables, sessions, reservations
-- -----------------------------------------------------------------------------
select app.define_tenant_policies('dining_areas',          'tables.view',   'tables.manage');
select app.define_tenant_policies('restaurant_tables',     'tables.view',   'tables.manage');
select app.define_tenant_policies('table_qr_tokens',       'tables.manage', 'tables.manage');
select app.define_tenant_policies('table_sessions',        'tables.view',   null);
select app.define_tenant_policies('table_session_guests',  'tables.view',   null);
select app.define_tenant_policies('reservations',          'reservations.view', 'reservations.manage');

-- -----------------------------------------------------------------------------
-- Menu (restaurant-wide)
-- -----------------------------------------------------------------------------
select app.define_tenant_policies('kitchen_stations',          'menu.view', 'menu.manage');
select app.define_tenant_policies('tax_rules',                 'menu.view', 'settings.manage', null);
select app.define_tenant_policies('menus',                     'menu.view', 'menu.manage', null);
select app.define_tenant_policies('menu_categories',           'menu.view', 'menu.manage', null);
select app.define_tenant_policies('menu_category_assignments', 'menu.view', 'menu.manage', null);
select app.define_tenant_policies('menu_items',                'menu.view', 'menu.manage', null);
select app.define_tenant_policies('menu_item_branch_overrides','menu.view', 'menu.availability');
select app.define_tenant_policies('menu_item_allergens',       'menu.view', 'menu.manage', null);
select app.define_tenant_policies('menu_item_variants',        'menu.view', 'menu.manage', null);
select app.define_tenant_policies('addon_groups',              'menu.view', 'menu.manage', null);
select app.define_tenant_policies('addons',                    'menu.view', 'menu.manage', null);
select app.define_tenant_policies('menu_item_addon_groups',    'menu.view', 'menu.manage', null);
select app.define_tenant_policies('food_media',                'menu.view', 'menu.manage', null);
select app.define_tenant_policies('food_3d_assets',            'menu.view', 'menu.manage', null);

create policy allergens_select on public.allergens for select to authenticated
  using (restaurant_id is null or app.has_permission(restaurant_id, 'menu.view') or app.is_platform_admin());
create policy allergens_write on public.allergens for all to authenticated
  using (restaurant_id is not null and app.has_permission(restaurant_id, 'menu.manage'))
  with check (restaurant_id is not null and app.has_permission(restaurant_id, 'menu.manage'));

-- -----------------------------------------------------------------------------
-- Customers, orders, kitchen, service
-- -----------------------------------------------------------------------------
select app.define_tenant_policies('customers',           'customers.view', 'customers.manage', null);
select app.define_tenant_policies('customer_favorites',  'customers.view', null, null);
select app.define_tenant_policies('orders',              'orders.view',    null);
select app.define_tenant_policies('order_items',         'orders.view',    null);
select app.define_tenant_policies('order_item_customizations', 'orders.view', null, null,
  'exists (select 1 from public.order_items oi where oi.id = order_item_id)');
select app.define_tenant_policies('order_status_history','orders.view',    null);
select app.define_tenant_policies('kitchen_tickets',     'kitchen.view',   null);
select app.define_tenant_policies('service_requests',    'tables.view',    null);
select app.define_tenant_policies('feedback',            'feedback.view',  null);

create policy notifications_select on public.notifications for select to authenticated
  using (
    recipient_user_id = auth.uid()
    or (audience_permission is not null and app.has_permission(restaurant_id, audience_permission, branch_id))
  );

create policy notification_reads_select on public.notification_reads for select to authenticated
  using (user_id = auth.uid());
create policy notification_reads_insert on public.notification_reads for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.notifications n where n.id = notification_id));

-- -----------------------------------------------------------------------------
-- Billing (read-only through RLS; writes via validated RPCs)
-- -----------------------------------------------------------------------------
select app.define_tenant_policies('cash_register_sessions', 'billing.view', null);
select app.define_tenant_policies('invoices',               'billing.view', null);
select app.define_tenant_policies('invoice_items',          'billing.view', null, null,
  'exists (select 1 from public.invoices i where i.id = invoice_id)');
select app.define_tenant_policies('invoice_discounts',      'billing.view', null, null,
  'exists (select 1 from public.invoices i where i.id = invoice_id)');
select app.define_tenant_policies('coupon_redemptions',     'billing.view', null, null,
  'exists (select 1 from public.invoices i where i.id = invoice_id)');
select app.define_tenant_policies('payments',               'billing.view', null);
select app.define_tenant_policies('refunds',                'billing.view', null, null,
  'exists (select 1 from public.payments p where p.id = payment_id)');
select app.define_tenant_policies('coupons',                'billing.view', 'customers.manage', null);
select app.define_tenant_policies('loyalty_transactions',   'customers.view', null, null);
-- payment_webhook_events, invoice_counters, order_counters, rate_limits:
-- RLS enabled with no policies → service role only.

-- -----------------------------------------------------------------------------
-- Inventory
-- -----------------------------------------------------------------------------
select app.define_tenant_policies('ingredients',          'inventory.view', 'inventory.manage', null);
select app.define_tenant_policies('inventory_levels',     'inventory.view', null);
select app.define_tenant_policies('recipes',              'inventory.view', 'inventory.manage', null);
select app.define_tenant_policies('recipe_ingredients',   'inventory.view', 'inventory.manage', null);
select app.define_tenant_policies('suppliers',            'inventory.view', 'purchasing.manage', null);
select app.define_tenant_policies('purchase_orders',      'inventory.view', 'purchasing.manage');
select app.define_tenant_policies('purchase_order_items', 'inventory.view', 'purchasing.manage', null,
  'exists (select 1 from public.purchase_orders po where po.id = purchase_order_id)');
select app.define_tenant_policies('goods_receipts',       'inventory.view', null);
select app.define_tenant_policies('stock_batches',        'inventory.view', null);
select app.define_tenant_policies('stock_transfers',      'inventory.view', null, 'from_branch_id');
select app.define_tenant_policies('stock_transfer_items', 'inventory.view', null, null,
  'exists (select 1 from public.stock_transfers st where st.id = stock_transfer_id)');
-- Receiving branch must also see inbound transfers.
create policy stock_transfers_select_inbound on public.stock_transfers for select to authenticated
  using (app.has_permission(restaurant_id, 'inventory.view', to_branch_id));

select app.define_tenant_policies('stock_movements', 'inventory.view', null);
-- Manual movements only; automated ones (sales, receipts, transfers) come from RPCs.
create policy stock_movements_insert_manual on public.stock_movements for insert to authenticated
  with check (
    movement_type in ('opening', 'adjustment', 'wastage')
    and created_by = auth.uid()
    and app.has_permission(restaurant_id, 'inventory.manage', branch_id)
  );

-- -----------------------------------------------------------------------------
-- Staff shifts & support
-- -----------------------------------------------------------------------------
create policy staff_shifts_select on public.staff_shifts for select to authenticated
  using (user_id = auth.uid() or app.has_permission(restaurant_id, 'staff.view', branch_id) or app.is_platform_admin());
create policy staff_shifts_insert on public.staff_shifts for insert to authenticated
  with check (user_id = auth.uid() and app.is_member(restaurant_id, branch_id));
create policy staff_shifts_update on public.staff_shifts for update to authenticated
  using (user_id = auth.uid() or app.has_permission(restaurant_id, 'staff.manage', branch_id))
  with check (user_id = auth.uid() or app.has_permission(restaurant_id, 'staff.manage', branch_id));

create policy support_tickets_select on public.support_tickets for select to authenticated
  using (app.has_permission(restaurant_id, 'settings.manage') or app.is_platform_admin());
create policy support_tickets_insert on public.support_tickets for insert to authenticated
  with check (opened_by = auth.uid() and app.has_permission(restaurant_id, 'settings.manage'));
create policy support_tickets_update on public.support_tickets for update to authenticated
  using (app.is_platform_admin()) with check (app.is_platform_admin());

-- -----------------------------------------------------------------------------
-- Sanity check: every public table has RLS enabled.
-- -----------------------------------------------------------------------------
do $$
declare v_missing text;
begin
  select string_agg(c.relname, ', ') into v_missing
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity;
  if v_missing is not null then
    raise exception 'RLS not enabled on: %', v_missing;
  end if;
end;
$$;
