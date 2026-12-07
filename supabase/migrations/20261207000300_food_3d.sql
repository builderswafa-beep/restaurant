-- =============================================================================
-- DineOS · 0014 · 3D food library guards
--
-- `food_3d_assets` rows are written by staff with menu.manage (RLS). These
-- triggers add the rules RLS cannot express:
--   * only GLB (all browsers, Android AR) and USDZ (iOS Quick Look) are
--     supported; the file extension must match the kind and the file must sit
--     under "<restaurant_id>/items/<item_id>/";
--   * showing a model to guests (is_published) requires menu.publish, and so
--     does deleting or replacing a model guests can currently see;
--   * a development / placeholder model (is_dev_asset) can never be shown to
--     guests, so no stand-in food reaches a real menu;
--   * replacing the file of a published model by a non-publisher hides it
--     again until a publisher re-approves it.
-- Trusted server code (no auth.uid()) and platform admins are not restricted,
-- except for the dev-asset and file rules, which always apply.
-- =============================================================================

alter table public.food_3d_assets
  add constraint food_3d_assets_dev_never_published check (not (is_dev_asset and is_published));

create or replace function app.guard_food_3d_asset()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_prefix text;
begin
  if tg_op = 'DELETE' then
    if old.is_published and not app.is_trusted_context()
       and not app.has_permission(old.restaurant_id, 'menu.publish') then
      raise exception 'Removing a model guests can see requires the menu.publish permission' using errcode = '42501';
    end if;
    return old;
  end if;

  if new.kind not in ('glb', 'usdz') then
    raise exception 'Only GLB and USDZ models are supported' using errcode = '22023';
  end if;
  v_prefix := new.restaurant_id::text || '/items/' || new.item_id::text || '/';
  if left(new.storage_path, length(v_prefix)) <> v_prefix
     or lower(new.storage_path) !~ ('\.' || new.kind::text || '$') then
    raise exception 'Model file path does not match the item or file type' using errcode = '22023';
  end if;
  if new.poster_path is not null
     and (left(new.poster_path, length(v_prefix)) <> v_prefix or lower(new.poster_path) !~ '\.(webp|png|jpe?g)$') then
    raise exception 'Poster image path does not match the item' using errcode = '22023';
  end if;
  -- Disabling (or a failed/processing file) always hides the model from guests.
  if new.is_published and (new.status <> 'ready' or not new.is_enabled) then
    new.is_published := false;
  end if;

  if app.is_trusted_context() or app.has_permission(new.restaurant_id, 'menu.publish') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.is_published then
      raise exception 'Showing models to guests requires the menu.publish permission' using errcode = '42501';
    end if;
    return new;
  end if;

  if new.is_published and not old.is_published then
    raise exception 'Showing models to guests requires the menu.publish permission' using errcode = '42501';
  end if;
  if old.is_published and new.is_published
     and (new.storage_path is distinct from old.storage_path
          or new.poster_path is distinct from old.poster_path
          or new.scale is distinct from old.scale
          or new.rotation_x_deg is distinct from old.rotation_x_deg
          or new.rotation_y_deg is distinct from old.rotation_y_deg
          or new.rotation_z_deg is distinct from old.rotation_z_deg
          or new.ar_enabled is distinct from old.ar_enabled) then
    -- A changed model needs a publisher's review before guests see it again.
    new.is_published := false;
  end if;
  return new;
end;
$$;

create trigger food_3d_assets_guard before insert or update or delete on public.food_3d_assets
  for each row execute function app.guard_food_3d_asset();
