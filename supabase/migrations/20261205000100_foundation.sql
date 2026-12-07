-- =============================================================================
-- DineOS · 0001 · Foundation
-- Extensions, private helper schema, enums and generic trigger functions.
-- Safe to run on a fresh Supabase project. Never contains demo data.
-- =============================================================================

create extension if not exists btree_gist with schema extensions;

-- Private schema for helper functions. It is NOT exposed through PostgREST
-- (only `public` is), so functions here cannot be called directly over HTTP.
create schema if not exists app;
grant usage on schema app to anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Enums
-- -----------------------------------------------------------------------------
create type public.restaurant_status as enum ('trial', 'active', 'suspended', 'cancelled');
create type public.subscription_status as enum ('trialing', 'active', 'past_due', 'cancelled', 'expired');
create type public.membership_status as enum ('invited', 'active', 'deactivated');

create type public.table_status as enum (
  'available', 'occupied', 'ordering', 'preparing', 'food_ready', 'served',
  'bill_requested', 'payment_pending', 'reserved', 'cleaning', 'disabled'
);
create type public.table_session_status as enum ('active', 'closing', 'closed', 'cancelled');
create type public.guest_status as enum ('pending', 'approved', 'rejected', 'expired');

create type public.order_status as enum (
  'placed', 'accepted', 'preparing', 'partially_ready', 'ready',
  'served', 'completed', 'rejected', 'cancelled'
);
create type public.order_item_status as enum (
  'pending', 'accepted', 'preparing', 'ready', 'served', 'rejected', 'cancelled'
);
create type public.order_type as enum ('dine_in', 'takeaway');
create type public.order_source as enum ('qr', 'waiter', 'pos');

create type public.service_request_type as enum ('waiter', 'water', 'cutlery', 'assistance', 'bill');
create type public.service_request_status as enum ('open', 'acknowledged', 'completed', 'cancelled');

create type public.reservation_status as enum (
  'waitlisted', 'pending', 'confirmed', 'seated', 'completed', 'cancelled', 'no_show'
);

create type public.diet_type as enum ('veg', 'non_veg', 'egg');
create type public.publish_status as enum ('draft', 'published', 'archived');
create type public.addon_group_kind as enum ('addon', 'choice', 'removal');
create type public.asset_kind as enum ('glb', 'gltf', 'usdz', 'image_sequence_360');
create type public.asset_status as enum ('processing', 'ready', 'failed');

create type public.invoice_status as enum ('draft', 'issued', 'partially_paid', 'paid', 'void', 'refunded');
create type public.payment_method as enum ('cash', 'card', 'upi', 'online', 'other');
create type public.payment_provider as enum ('manual', 'razorpay', 'stripe');
create type public.payment_status as enum ('pending', 'succeeded', 'failed', 'cancelled', 'refunded', 'partially_refunded');
create type public.refund_status as enum ('pending', 'succeeded', 'failed');
create type public.discount_type as enum ('percentage', 'fixed');
create type public.cash_session_status as enum ('open', 'closed');

create type public.stock_movement_type as enum (
  'opening', 'purchase_receipt', 'sale_consumption', 'sale_reversal',
  'adjustment', 'wastage', 'transfer_in', 'transfer_out'
);
create type public.stock_deduction_policy as enum ('on_accept', 'on_ready', 'disabled');
create type public.purchase_order_status as enum ('draft', 'sent', 'partially_received', 'received', 'cancelled');
create type public.stock_transfer_status as enum ('draft', 'in_transit', 'received', 'cancelled');

create type public.actor_type as enum ('staff', 'customer', 'system', 'platform', 'webhook');
create type public.loyalty_kind as enum ('earn', 'redeem', 'adjust', 'expire');
create type public.support_status as enum ('open', 'pending', 'resolved', 'closed');

-- -----------------------------------------------------------------------------
-- Generic helpers
-- -----------------------------------------------------------------------------

-- Keeps updated_at current on every UPDATE.
create or replace function app.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Blocks UPDATE/DELETE on append-only ledgers (stock movements, audit logs …).
create or replace function app.prevent_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Table %.% is append-only', tg_table_schema, tg_table_name
    using errcode = 'P0001';
end;
$$;

-- Attaches the touch trigger to a table that has an updated_at column.
create or replace function app.attach_updated_at(p_table regclass)
returns void
language plpgsql
set search_path = ''
as $$
begin
  execute format(
    'create trigger set_updated_at before update on %s for each row execute function app.touch_updated_at()',
    p_table
  );
end;
$$;

-- Safe uuid cast (used by storage policies on user-supplied object paths).
create or replace function app.try_uuid(p_text text)
returns uuid
language plpgsql
immutable
set search_path = ''
as $$
begin
  return p_text::uuid;
exception when others then
  return null;
end;
$$;

-- Unguessable random token (two v4 uuids ≈ 244 bits of entropy), hex encoded.
create or replace function app.random_token()
returns text
language sql
volatile
set search_path = ''
as $$
  select replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
$$;

-- Lower-case hex sha256 for hashing bearer tokens before storage/lookup.
create or replace function app.sha256_hex(p_value text)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(sha256(convert_to(p_value, 'UTF8')), 'hex');
$$;
