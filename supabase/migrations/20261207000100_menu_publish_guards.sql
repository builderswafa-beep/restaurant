-- =============================================================================
-- DineOS · 0012 · Menu publishing guards
--
-- RLS lets anyone with `menu.manage` write menu rows. Publishing (what guests
-- see and pay) needs `menu.publish`, and price overrides need `menu.manage`,
-- so these triggers close the gaps RLS alone cannot express:
--   * status changes (draft → published → archived) require menu.publish;
--   * a published item's live columns can only be changed by a publisher —
--     everyone else stages edits in `pending_changes`;
--   * variants of a published item, and add-on prices used by published items,
--     require menu.publish;
--   * branch price overrides require menu.manage (menu.availability may only
--     toggle availability).
-- Trusted server code (no auth.uid()) and platform admins are not restricted.
-- =============================================================================

create or replace function app.is_trusted_context()
returns boolean
language sql
stable
set search_path = ''
as $$
  select auth.uid() is null or app.is_platform_admin();
$$;

create or replace function app.guard_menu_item_publish()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  -- Columns staff without menu.publish may still change on a published item.
  v_operational constant text[] := array['pending_changes', 'is_available', 'sort_order', 'updated_at'];
  v_can_publish boolean;
begin
  if tg_op = 'UPDATE' and new.status is distinct from old.status then
    if new.status = 'published' then
      new.published_at := now();
      new.archived_at := null;
    elsif new.status = 'archived' then
      new.archived_at := now();
    end if;
  elsif tg_op = 'INSERT' and new.status = 'published' then
    new.published_at := now();
  end if;

  if app.is_trusted_context() then
    return new;
  end if;

  v_can_publish := app.has_permission(new.restaurant_id, 'menu.publish');
  if v_can_publish then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.status <> 'draft' then
      raise exception 'Publishing menu items requires the menu.publish permission' using errcode = '42501';
    end if;
    return new;
  end if;

  if new.status is distinct from old.status then
    raise exception 'Publishing menu items requires the menu.publish permission' using errcode = '42501';
  end if;

  if old.status = 'published'
     and (to_jsonb(new) - v_operational) is distinct from (to_jsonb(old) - v_operational) then
    raise exception 'Changes to a published item must be staged for review'
      using errcode = '42501', hint = 'Save the edit as pending changes; a publisher applies it.';
  end if;
  return new;
end;
$$;

create trigger menu_items_publish_guard before insert or update on public.menu_items
  for each row execute function app.guard_menu_item_publish();

-- Variants of a published item change what guests pay: publishers only.
create or replace function app.guard_variant_publish()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_row public.menu_item_variants := coalesce(new, old);
begin
  if app.is_trusted_context() or app.has_permission(v_row.restaurant_id, 'menu.publish') then
    return coalesce(new, old);
  end if;
  if exists (
    select 1 from public.menu_items i
    where i.id in (v_row.item_id, old.item_id) and i.status = 'published'
  ) then
    raise exception 'Variants of a published item can only be changed by a publisher' using errcode = '42501';
  end if;
  return coalesce(new, old);
end;
$$;

create trigger menu_item_variants_publish_guard before insert or update or delete on public.menu_item_variants
  for each row execute function app.guard_variant_publish();

-- Add-on prices are shared by every item using the group.
create or replace function app.guard_addon_price()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if app.is_trusted_context() or app.has_permission(new.restaurant_id, 'menu.publish') then
    return new;
  end if;
  if (tg_op = 'INSERT' or new.price_minor is distinct from old.price_minor)
     and exists (
       select 1 from public.menu_item_addon_groups g
       join public.menu_items i on i.id = g.item_id
       where g.group_id = new.group_id and i.status = 'published'
     ) then
    raise exception 'Add-on prices used by published items can only be changed by a publisher' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger addons_price_guard before insert or update on public.addons
  for each row execute function app.guard_addon_price();

-- Branch overrides: menu.availability may pause/resume, only menu.manage may set prices.
create or replace function app.guard_branch_override_price()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if app.is_trusted_context() then
    return new;
  end if;
  if (tg_op = 'INSERT' and new.price_minor is not null)
     or (tg_op = 'UPDATE' and new.price_minor is distinct from old.price_minor) then
    if not app.has_permission(new.restaurant_id, 'menu.manage', new.branch_id) then
      raise exception 'Setting branch prices requires the menu.manage permission' using errcode = '42501';
    end if;
  end if;
  new.updated_by := auth.uid();
  return new;
end;
$$;

create trigger menu_item_branch_overrides_price_guard before insert or update on public.menu_item_branch_overrides
  for each row execute function app.guard_branch_override_price();
