-- =============================================================================
-- DineOS · 0010 · Realtime publication, customer broadcast triggers, storage
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Staff realtime: Postgres Changes (RLS-filtered per subscriber).
-- -----------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table
      public.orders,
      public.order_items,
      public.kitchen_tickets,
      public.service_requests,
      public.restaurant_tables,
      public.table_sessions,
      public.table_session_guests,
      public.notifications,
      public.payments,
      public.invoices,
      public.menu_items,
      public.menu_item_branch_overrides,
      public.reservations;
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- Customer realtime: anonymous diners cannot use Postgres Changes (RLS denies
-- anon). Instead, every status change is broadcast to the session's
-- unguessable channel `session:<realtime_channel>` with a minimal payload; the
-- client then refetches authoritative state through the guest API.
-- -----------------------------------------------------------------------------
create or replace function app.broadcast_session_event(p_session uuid, p_event text, p_payload jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_channel text;
begin
  if p_session is null then
    return;
  end if;
  select realtime_channel into v_channel from public.table_sessions where id = p_session;
  if v_channel is null then
    return;
  end if;
  begin
    perform realtime.send(p_payload, p_event, 'session:' || v_channel, false);
  exception when others then
    -- Broadcast is best-effort; clients also reconcile by polling. Never fail
    -- the business transaction because realtime is unavailable.
    raise warning 'realtime broadcast failed: %', sqlerrm;
  end;
end;
$$;

create or replace function app.on_order_status_broadcast()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status or new.estimated_ready_at is distinct from old.estimated_ready_at then
    perform app.broadcast_session_event(
      new.table_session_id,
      'order_updated',
      jsonb_build_object('order_id', new.id, 'status', new.status, 'at', now())
    );
  end if;
  return new;
end;
$$;
create trigger orders_broadcast after insert or update on public.orders
  for each row execute function app.on_order_status_broadcast();

create or replace function app.on_order_item_status_broadcast()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_session uuid;
begin
  if new.status is distinct from old.status then
    select table_session_id into v_session from public.orders where id = new.order_id;
    perform app.broadcast_session_event(
      v_session,
      'order_item_updated',
      jsonb_build_object('order_id', new.order_id, 'order_item_id', new.id, 'status', new.status, 'at', now())
    );
  end if;
  return new;
end;
$$;
create trigger order_items_broadcast after update on public.order_items
  for each row execute function app.on_order_item_status_broadcast();

create or replace function app.on_service_request_broadcast()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.broadcast_session_event(
    new.table_session_id,
    'service_request_updated',
    jsonb_build_object('request_id', new.id, 'type', new.type, 'status', new.status, 'at', now())
  );
  return new;
end;
$$;
create trigger service_requests_broadcast after insert or update on public.service_requests
  for each row execute function app.on_service_request_broadcast();

-- -----------------------------------------------------------------------------
-- Storage buckets. Every object key starts with "<restaurant_id>/".
-- Public buckets serve menu imagery and 3D models to diners via CDN URLs;
-- writes are restricted to staff with the relevant permission.
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('menu-media', 'menu-media', true, 8388608,
    array['image/jpeg', 'image/png', 'image/webp', 'image/avif']),
  ('food-3d', 'food-3d', true, 52428800,
    array['model/gltf-binary', 'model/gltf+json', 'model/vnd.usdz+zip', 'model/vnd.pixar.usd', 'application/octet-stream', 'image/jpeg', 'image/webp', 'image/png']),
  ('branding', 'branding', true, 4194304,
    array['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml']),
  ('exports', 'exports', false, 52428800,
    array['text/csv', 'application/pdf'])
on conflict (id) do nothing;

create or replace function app.storage_restaurant(p_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select app.try_uuid(split_part(p_name, '/', 1));
$$;

create policy "menu media write" on storage.objects for insert to authenticated
  with check (bucket_id in ('menu-media', 'food-3d')
              and app.has_permission(app.storage_restaurant(name), 'menu.manage'));
create policy "menu media update" on storage.objects for update to authenticated
  using (bucket_id in ('menu-media', 'food-3d')
         and app.has_permission(app.storage_restaurant(name), 'menu.manage'));
create policy "menu media delete" on storage.objects for delete to authenticated
  using (bucket_id in ('menu-media', 'food-3d')
         and app.has_permission(app.storage_restaurant(name), 'menu.manage'));

create policy "branding write" on storage.objects for insert to authenticated
  with check (bucket_id = 'branding' and app.has_permission(app.storage_restaurant(name), 'settings.manage'));
create policy "branding update" on storage.objects for update to authenticated
  using (bucket_id = 'branding' and app.has_permission(app.storage_restaurant(name), 'settings.manage'));
create policy "branding delete" on storage.objects for delete to authenticated
  using (bucket_id = 'branding' and app.has_permission(app.storage_restaurant(name), 'settings.manage'));

create policy "exports read" on storage.objects for select to authenticated
  using (bucket_id = 'exports' and app.has_permission(app.storage_restaurant(name), 'reports.export'));
