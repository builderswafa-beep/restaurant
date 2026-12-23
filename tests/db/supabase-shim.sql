-- Minimal stand-in for the parts of a Supabase Postgres instance the DineOS
-- migrations depend on. Used ONLY by the PGlite test harness.

create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;

create schema extensions;
create schema auth;

create table auth.users (
  id uuid primary key default gen_random_uuid(),
  email text unique,
  email_confirmed_at timestamptz,
  phone text unique,
  phone_confirmed_at timestamptz,
  raw_user_meta_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create type auth.factor_status as enum ('unverified', 'verified');
create table auth.mfa_factors (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  status auth.factor_status not null
);

create function auth.uid() returns uuid
language sql stable
as $$
  select nullif(
    coalesce(
      current_setting('request.jwt.claim.sub', true),
      (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
    ),
    ''
  )::uuid;
$$;

create schema storage;
create table storage.buckets (
  id text primary key,
  name text not null,
  public boolean not null default false,
  file_size_limit bigint,
  allowed_mime_types text[]
);
create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets (id),
  name text not null,
  owner uuid,
  metadata jsonb
);
alter table storage.objects enable row level security;

create schema realtime;
create table realtime.test_messages (
  id bigint generated always as identity primary key,
  topic text not null,
  event text not null,
  payload jsonb not null,
  private boolean not null
);
create function realtime.send(payload jsonb, event text, topic text, private boolean default true)
returns void language sql
as $$ insert into realtime.test_messages (topic, event, payload, private) values (topic, event, payload, private); $$;

create publication supabase_realtime;

-- Supabase default grants, as on current projects: tables created by `postgres` in
-- `public` give the API roles only REFERENCES/TRIGGER/TRUNCATE, sequences nothing,
-- and functions are not executable by default. Migrations must grant what the API
-- needs explicitly (see 20261207000700_data_api_grants.sql).
grant usage on schema public, auth, storage, realtime to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
alter default privileges in schema public grant references, trigger, truncate on tables to authenticated, service_role;
alter default privileges in schema public revoke execute on functions from public;
grant all on storage.objects, storage.buckets to authenticated, service_role;
grant select on realtime.test_messages to authenticated, service_role;
