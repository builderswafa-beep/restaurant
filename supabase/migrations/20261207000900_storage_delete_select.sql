-- =============================================================================
-- DineOS · Storage delete fix
--
-- Supabase Storage needs SELECT as well as DELETE permission on storage.objects to
-- remove a file. The public buckets had DELETE policies but no SELECT policy (guests
-- read them through public URLs, which bypass RLS), so removing a menu photo, a 3D
-- model or a logo deleted the database row and silently left the file in storage.
--
-- These policies give the same staff who may delete the files the SELECT access the
-- delete needs. Public reads are unchanged.
-- =============================================================================

create policy "menu media select" on storage.objects
  for select to authenticated
  using (
    bucket_id = any (array['menu-media', 'food-3d'])
    and app.has_permission(app.storage_restaurant(name), 'menu.manage')
  );

create policy "branding select" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'branding'
    and app.has_permission(app.storage_restaurant(name), 'settings.manage')
  );
