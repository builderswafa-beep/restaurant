-- =============================================================================
-- Swiggy & Zomato orders through UrbanPiper (POS integration).
--
-- * UrbanPiper relays each aggregator order to /api/webhooks/urbanpiper. The
--   route checks the secret header we register with UrbanPiper (their webhook
--   calls are not signed) and then calls ingest_urbanpiper_order as service_role.
-- * Platform items are mapped to menu items (explicit link table, or the
--   UrbanPiper merchant id IS the DineOS menu item / variant / add-on id).
-- * Order prices are computed here from the DineOS menu, exactly like POS
--   orders. The platform's own totals are kept apart in delivery_orders.
-- * Status changes made in DineOS are queued in delivery_status_outbox and
--   pushed to UrbanPiper by the server.
-- * API key and webhook secret hash live in app.delivery_integration_secrets,
--   which no API role can read.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
create table public.delivery_integrations (
  id                    uuid primary key default gen_random_uuid(),
  restaurant_id         uuid not null references public.restaurants (id) on delete cascade,
  branch_id             uuid not null,
  provider              text not null default 'urbanpiper' check (provider = 'urbanpiper'),
  biz_id                text not null check (biz_id ~ '^[0-9]{1,20}$'),
  location_ref_id       text not null check (length(trim(location_ref_id)) between 1 and 100),
  api_base_url          text not null default 'https://pos-int.urbanpiper.com'
                        check (api_base_url ~ '^https://([a-z0-9-]+\.)*urbanpiper\.com$'),
  api_username          text check (length(api_username) between 1 and 120),
  api_key_set           boolean not null default false,
  webhook_secret_set_at timestamptz,
  order_webhook_id      text check (length(order_webhook_id) <= 40),
  status_webhook_id     text check (length(status_webhook_id) <= 40),
  enabled               boolean not null default false,
  auto_accept           boolean not null default false,
  last_order_at         timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (id, restaurant_id),
  unique (restaurant_id, provider),
  unique (provider, biz_id),
  foreign key (branch_id, restaurant_id) references public.branches (id, restaurant_id)
);
select app.attach_updated_at('public.delivery_integrations');

-- Server-only secrets: outside the API schema, no grants to any API role.
create table app.delivery_integration_secrets (
  integration_id       uuid primary key references public.delivery_integrations (id) on delete cascade,
  api_key              text check (length(api_key) between 8 and 200),
  webhook_secret_hash  text check (webhook_secret_hash ~ '^[0-9a-f]{64}$'),
  updated_at           timestamptz not null default now()
);
revoke all on app.delivery_integration_secrets from public, anon, authenticated, service_role;

-- Platform item / option -> DineOS menu mapping (only needed when the UrbanPiper
-- catalogue does not use DineOS ids as merchant ids).
create table public.delivery_item_links (
  id              uuid primary key default gen_random_uuid(),
  restaurant_id   uuid not null references public.restaurants (id) on delete cascade,
  provider        text not null default 'urbanpiper' check (provider = 'urbanpiper'),
  kind            text not null check (kind in ('item', 'option')),
  external_ref    text not null check (length(trim(external_ref)) between 1 and 100),
  external_title  text check (length(external_title) <= 160),
  menu_item_id    uuid,
  variant_id      uuid,
  addon_id        uuid,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (restaurant_id, provider, kind, external_ref),
  foreign key (menu_item_id, restaurant_id) references public.menu_items (id, restaurant_id) on delete cascade,
  foreign key (variant_id, restaurant_id) references public.menu_item_variants (id, restaurant_id) on delete cascade,
  foreign key (addon_id, restaurant_id) references public.addons (id, restaurant_id) on delete cascade,
  check (
    (kind = 'item' and menu_item_id is not null and variant_id is null and addon_id is null)
    or (kind = 'option' and menu_item_id is null and ((variant_id is not null) <> (addon_id is not null)))
  )
);
select app.attach_updated_at('public.delivery_item_links');

-- One row per imported aggregator order. Platform money is kept here, apart
-- from the server-priced DineOS order.
create table public.delivery_orders (
  id                       uuid primary key default gen_random_uuid(),
  restaurant_id            uuid not null references public.restaurants (id) on delete cascade,
  branch_id                uuid not null,
  integration_id           uuid not null references public.delivery_integrations (id) on delete cascade,
  order_id                 uuid not null unique,
  channel                  public.order_source not null,
  external_order_id        text not null check (length(external_order_id) between 1 and 64),
  channel_order_id         text check (length(channel_order_id) <= 64),
  external_state           text not null default 'Placed' check (length(external_state) <= 40),
  platform_subtotal_minor  bigint,
  platform_discount_minor  bigint,
  platform_charges_minor   bigint,
  platform_taxes_minor     bigint,
  platform_total_minor     bigint,
  platform_payable_minor   bigint,
  payment_option           text check (length(payment_option) <= 40),
  customer_name            text check (length(customer_name) <= 120),
  unmapped_options         jsonb not null default '[]'::jsonb,
  payload                  jsonb not null,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  unique (integration_id, external_order_id),
  foreign key (order_id, restaurant_id) references public.orders (id, restaurant_id) on delete cascade,
  foreign key (branch_id, restaurant_id) references public.branches (id, restaurant_id)
);
create index delivery_orders_branch_idx on public.delivery_orders (branch_id, created_at desc);
select app.attach_updated_at('public.delivery_orders');

-- Status updates waiting to be pushed to UrbanPiper.
create table public.delivery_status_outbox (
  id                 uuid primary key default gen_random_uuid(),
  restaurant_id      uuid not null references public.restaurants (id) on delete cascade,
  branch_id          uuid not null,
  delivery_order_id  uuid not null references public.delivery_orders (id) on delete cascade,
  new_status         text not null check (new_status in ('Acknowledged', 'Food Ready', 'Cancelled')),
  reason_code        text check (length(reason_code) <= 40),
  message            text check (length(message) <= 200),
  extra              jsonb not null default '{}'::jsonb,
  state              text not null default 'pending' check (state in ('pending', 'sent', 'failed')),
  attempts           integer not null default 0,
  last_error         text check (length(last_error) <= 300),
  created_at         timestamptz not null default now(),
  sent_at            timestamptz,
  unique (delivery_order_id, new_status)
);
create index delivery_status_outbox_pending_idx on public.delivery_status_outbox (restaurant_id, created_at) where state <> 'sent';

-- Webhook deliveries (for the settings page: failed imports and retry).
create table public.delivery_webhook_events (
  id                 uuid primary key default gen_random_uuid(),
  restaurant_id      uuid not null references public.restaurants (id) on delete cascade,
  integration_id     uuid not null references public.delivery_integrations (id) on delete cascade,
  event_type         text not null check (length(event_type) <= 40),
  external_order_id  text check (length(external_order_id) <= 64),
  status             text not null check (status in ('processed', 'failed', 'ignored')),
  error              text check (length(error) <= 1000),
  payload            jsonb not null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index delivery_webhook_events_idx on public.delivery_webhook_events (restaurant_id, created_at desc);
select app.attach_updated_at('public.delivery_webhook_events');

-- Bills created for Swiggy/Zomato orders carry the channel.
alter table public.invoices add column if not exists source public.order_source;

alter table public.delivery_integrations enable row level security;
alter table public.delivery_item_links enable row level security;
alter table public.delivery_orders enable row level security;
alter table public.delivery_status_outbox enable row level security;
alter table public.delivery_webhook_events enable row level security;
select app.define_tenant_policies('delivery_integrations', 'settings.manage', null, null);
select app.define_tenant_policies('delivery_item_links', 'settings.manage', 'settings.manage', null);
select app.define_tenant_policies('delivery_orders', 'orders.view', null);
select app.define_tenant_policies('delivery_status_outbox', 'orders.view', null);
select app.define_tenant_policies('delivery_webhook_events', 'settings.manage', null, null);
grant select, insert, update, delete on public.delivery_integrations, public.delivery_item_links, public.delivery_orders,
  public.delivery_status_outbox, public.delivery_webhook_events to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Helpers
-- -----------------------------------------------------------------------------
-- Platform amounts arrive as decimal major units (e.g. 625.25).
create or replace function app.major_to_minor(p_value jsonb)
returns bigint
language sql
immutable
set search_path = ''
as $$
  select case when jsonb_typeof(p_value) = 'number' then round((p_value #>> '{}')::numeric * 100)::bigint end
$$;

-- Keep only the customer's name: contact details and address are not stored.
create or replace function app.strip_delivery_pii(p_payload jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case
    when jsonb_typeof(p_payload) = 'object' and p_payload ? 'customer'
      then jsonb_set(p_payload, '{customer}', jsonb_build_object('name', p_payload #> '{customer,name}'))
    else p_payload
  end
$$;

-- -----------------------------------------------------------------------------
-- Owner settings (settings.manage)
-- -----------------------------------------------------------------------------
create or replace function public.save_delivery_integration(
  p_restaurant uuid,
  p_branch uuid,
  p_biz_id text,
  p_location_ref_id text,
  p_api_base_url text,
  p_api_username text,
  p_api_key text,          -- null or empty keeps the stored key
  p_enabled boolean,
  p_auto_accept boolean
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_key text := nullif(trim(coalesce(p_api_key, '')), '');
  v_has_key boolean;
begin
  if not app.has_permission(p_restaurant, 'settings.manage') then
    raise exception 'forbidden';
  end if;
  if not exists (select 1 from public.branches where id = p_branch and restaurant_id = p_restaurant) then
    raise exception 'invalid_request' using detail = 'branch';
  end if;
  if exists (select 1 from public.delivery_integrations where provider = 'urbanpiper' and biz_id = trim(p_biz_id) and restaurant_id <> p_restaurant) then
    raise exception 'invalid_request' using detail = 'biz_id_in_use';
  end if;

  insert into public.delivery_integrations as d (restaurant_id, branch_id, provider, biz_id, location_ref_id, api_base_url, api_username, enabled, auto_accept)
  values (p_restaurant, p_branch, 'urbanpiper', trim(p_biz_id), trim(p_location_ref_id), trim(p_api_base_url),
          nullif(trim(coalesce(p_api_username, '')), ''), false, coalesce(p_auto_accept, false))
  on conflict (restaurant_id, provider) do update set
    branch_id = excluded.branch_id,
    biz_id = excluded.biz_id,
    location_ref_id = excluded.location_ref_id,
    api_base_url = excluded.api_base_url,
    api_username = excluded.api_username,
    auto_accept = excluded.auto_accept
  returning d.id into v_id;

  insert into app.delivery_integration_secrets (integration_id) values (v_id) on conflict (integration_id) do nothing;
  if v_key is not null then
    update app.delivery_integration_secrets set api_key = v_key, updated_at = now() where integration_id = v_id;
  end if;
  select api_key is not null into v_has_key from app.delivery_integration_secrets where integration_id = v_id;

  if coalesce(p_enabled, false) and (not v_has_key or (select api_username from public.delivery_integrations where id = v_id) is null) then
    raise exception 'invalid_request' using detail = 'credentials_required';
  end if;
  update public.delivery_integrations set api_key_set = v_has_key, enabled = coalesce(p_enabled, false) where id = v_id;
  return v_id;
end;
$$;

-- Stores the SHA-256 of a freshly generated webhook secret (the secret itself
-- never reaches the database) and the UrbanPiper webhook ids it was registered under.
create or replace function public.set_delivery_webhook(
  p_restaurant uuid,
  p_secret_hash text,
  p_order_webhook_id text default null,
  p_status_webhook_id text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not app.has_permission(p_restaurant, 'settings.manage') then
    raise exception 'forbidden';
  end if;
  if p_secret_hash is null or p_secret_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid_request' using detail = 'secret';
  end if;
  select id into v_id from public.delivery_integrations where restaurant_id = p_restaurant and provider = 'urbanpiper';
  if v_id is null then
    raise exception 'not_found';
  end if;
  insert into app.delivery_integration_secrets (integration_id, webhook_secret_hash) values (v_id, p_secret_hash)
  on conflict (integration_id) do update set webhook_secret_hash = excluded.webhook_secret_hash, updated_at = now();
  update public.delivery_integrations set
    webhook_secret_set_at = now(),
    order_webhook_id = coalesce(nullif(trim(p_order_webhook_id), ''), order_webhook_id),
    status_webhook_id = coalesce(nullif(trim(p_status_webhook_id), ''), status_webhook_id)
  where id = v_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- Server-only (service_role)
-- -----------------------------------------------------------------------------
create or replace function public.delivery_integration_credentials(p_restaurant uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'integration_id', i.id, 'restaurant_id', i.restaurant_id, 'branch_id', i.branch_id, 'biz_id', i.biz_id,
    'location_ref_id', i.location_ref_id, 'api_base_url', i.api_base_url, 'api_username', i.api_username,
    'api_key', s.api_key, 'enabled', i.enabled)
  from public.delivery_integrations i
  left join app.delivery_integration_secrets s on s.integration_id = i.id
  where i.restaurant_id = p_restaurant and i.provider = 'urbanpiper'
$$;

-- Webhook authentication: business id + SHA-256 of the secret header.
create or replace function public.resolve_delivery_webhook(p_biz_id text, p_secret_hash text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select i.id
  from public.delivery_integrations i
  join app.delivery_integration_secrets s on s.integration_id = i.id
  where i.provider = 'urbanpiper' and i.biz_id = p_biz_id
    and s.webhook_secret_hash is not null and s.webhook_secret_hash = p_secret_hash
$$;

create or replace function public.log_delivery_webhook_event(
  p_integration uuid,
  p_event_type text,
  p_external_order_id text,
  p_status text,
  p_error text,
  p_payload jsonb,
  p_event_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_event_id is not null then
    update public.delivery_webhook_events set status = p_status, error = left(p_error, 1000)
    where id = p_event_id and integration_id = p_integration
    returning id into v_id;
    return v_id;
  end if;
  insert into public.delivery_webhook_events (restaurant_id, integration_id, event_type, external_order_id, status, error, payload)
  select i.restaurant_id, i.id, left(coalesce(p_event_type, 'unknown'), 40), left(p_external_order_id, 64), p_status,
         left(p_error, 1000), app.strip_delivery_pii(coalesce(p_payload, '{}'::jsonb))
  from public.delivery_integrations i where i.id = p_integration
  returning id into v_id;
  return v_id;
end;
$$;

-- Import one UrbanPiper order relay payload as a DineOS takeaway order with
-- kitchen tickets and a draft bill. Idempotent on the UrbanPiper order id.
create or replace function public.ingest_urbanpiper_order(p_integration uuid, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_int public.delivery_integrations;
  v_restaurant public.restaurants;
  v_settings public.restaurant_settings;
  v_details jsonb := p_payload #> '{order,details}';
  v_items jsonb := p_payload #> '{order,items}';
  v_ext_id text;
  v_channel public.order_source;
  v_channel_label text;
  v_channel_order_id text;
  v_existing public.delivery_orders;
  v_order_id uuid;
  v_delivery_id uuid;
  v_business_date date;
  v_counter integer;
  v_order_number text;
  v_line jsonb;
  v_opt jsonb;
  v_ref text;
  v_title text;
  v_item_id uuid;
  v_item record;
  v_qty numeric;
  v_opt_qty integer;
  v_link_variant uuid;
  v_link_addon uuid;
  v_var_id uuid;
  v_var_name text;
  v_var_price bigint;
  v_variant_id uuid;
  v_variant_name text;
  v_unit bigint;
  v_add_id uuid;
  v_add_name text;
  v_add_price bigint;
  v_add_kind public.addon_group_kind;
  v_add_group text;
  v_addon_sum bigint;
  v_addon_rows jsonb;
  v_extra text[];
  v_unmapped_items jsonb := '[]'::jsonb;
  v_unmapped_options jsonb := '[]'::jsonb;
  v_tax record;
  v_bps integer;
  v_line_subtotal bigint;
  v_line_tax bigint;
  v_line_total bigint;
  v_instructions text;
  v_order_item uuid;
  v_subtotal bigint := 0;
  v_tax_total bigint := 0;
  v_invoice_id uuid;
  v_payment text;
begin
  select * into v_int from public.delivery_integrations where id = p_integration for update; -- serialises imports
  if v_int.id is null or not v_int.enabled then
    raise exception 'integration_disabled';
  end if;
  if jsonb_typeof(v_details) is distinct from 'object' then
    raise exception 'invalid_payload' using detail = 'order.details';
  end if;
  v_ext_id := nullif(trim(v_details ->> 'id'), '');
  if v_ext_id is null or length(v_ext_id) > 64 then
    raise exception 'invalid_payload' using detail = 'order.details.id';
  end if;

  select * into v_existing from public.delivery_orders where integration_id = v_int.id and external_order_id = v_ext_id;
  if v_existing.id is not null then
    return jsonb_build_object('order_id', v_existing.order_id, 'duplicate', true,
      'order_number', (select order_number from public.orders where id = v_existing.order_id));
  end if;

  v_channel_label := lower(coalesce(v_details ->> 'channel', ''));
  if v_channel_label not in ('swiggy', 'zomato') then
    raise exception 'unsupported_channel' using detail = left(v_channel_label, 40);
  end if;
  v_channel := v_channel_label::public.order_source;
  v_channel_label := initcap(v_channel_label);
  if (p_payload #>> '{order,store,merchant_ref_id}') is distinct from v_int.location_ref_id then
    raise exception 'unknown_store' using detail = left(coalesce(p_payload #>> '{order,store,merchant_ref_id}', ''), 100);
  end if;
  if jsonb_typeof(v_items) is distinct from 'array' or jsonb_array_length(v_items) not between 1 and 100 then
    raise exception 'invalid_payload' using detail = 'order.items';
  end if;

  select * into v_restaurant from public.restaurants where id = v_int.restaurant_id;
  if v_restaurant.status not in ('trial', 'active') then
    raise exception 'restaurant_inactive';
  end if;
  select * into v_settings from public.restaurant_settings where restaurant_id = v_int.restaurant_id;
  v_channel_order_id := left(nullif(trim(v_details #>> '{ext_platforms,0,id}'), ''), 64);

  v_business_date := app.branch_business_date(v_int.branch_id);
  insert into public.order_counters as c (branch_id, business_date, last_value)
  values (v_int.branch_id, v_business_date, 1)
  on conflict (branch_id, business_date) do update set last_value = c.last_value + 1
  returning last_value into v_counter;
  v_order_number := coalesce(v_settings.order_number_prefix, '') || lpad(v_counter::text, 3, '0');

  insert into public.orders (
    restaurant_id, branch_id, order_number, business_date, order_type, source, status,
    idempotency_key, currency, prices_include_tax, notes, placed_by
  ) values (
    v_int.restaurant_id, v_int.branch_id, v_order_number, v_business_date, 'takeaway', v_channel, 'placed',
    'urbanpiper-' || v_ext_id, v_restaurant.currency, coalesce(v_settings.prices_include_tax, false),
    nullif(left(trim(coalesce(v_details ->> 'instructions', '')), 500), ''), null
  )
  returning id into v_order_id;

  for v_line in select value from jsonb_array_elements(v_items)
  loop
    if jsonb_typeof(v_line) <> 'object' then
      raise exception 'invalid_payload' using detail = 'order.items';
    end if;
    v_title := left(coalesce(v_line ->> 'title', ''), 120);
    v_ref := nullif(trim(v_line ->> 'merchant_id'), '');

    -- Item: explicit link first, else the merchant id is the DineOS menu item id.
    v_item_id := null;
    if v_ref is not null then
      select l.menu_item_id into v_item_id from public.delivery_item_links l
      where l.restaurant_id = v_int.restaurant_id and l.provider = 'urbanpiper' and l.kind = 'item' and l.external_ref = v_ref;
      if v_item_id is null then
        select i.id into v_item_id from public.menu_items i where i.id = app.try_uuid(v_ref) and i.restaurant_id = v_int.restaurant_id;
      end if;
    end if;
    if v_item_id is null then
      v_unmapped_items := v_unmapped_items || jsonb_build_object('ref', coalesce(v_ref, ''), 'title', v_title);
      continue;
    end if;

    select i.*, o.price_minor as branch_price into v_item
    from public.menu_items i
    left join public.menu_item_branch_overrides o on o.item_id = i.id and o.branch_id = v_int.branch_id
    where i.id = v_item_id;

    v_qty := case when jsonb_typeof(v_line -> 'quantity') = 'number' then (v_line ->> 'quantity')::numeric end;
    if v_qty is null or v_qty <> trunc(v_qty) or v_qty < 1 or v_qty > 999 then
      raise exception 'invalid_payload' using detail = 'quantity: ' || v_title;
    end if;

    v_variant_id := null;
    v_variant_name := null;
    v_unit := null;
    v_addon_sum := 0;
    v_addon_rows := '[]'::jsonb;
    v_extra := '{}';

    for v_opt in select value from jsonb_array_elements(case when jsonb_typeof(v_line -> 'options_to_add') = 'array' then v_line -> 'options_to_add' else '[]'::jsonb end)
    loop
      v_ref := nullif(trim(v_opt ->> 'merchant_id'), '');
      v_opt_qty := case when jsonb_typeof(v_opt -> 'quantity') = 'number' then greatest(1, least(20, (v_opt ->> 'quantity')::numeric::integer)) else 1 end;
      v_link_variant := null;
      v_link_addon := null;
      if v_ref is not null then
        select l.variant_id, l.addon_id into v_link_variant, v_link_addon from public.delivery_item_links l
        where l.restaurant_id = v_int.restaurant_id and l.provider = 'urbanpiper' and l.kind = 'option' and l.external_ref = v_ref;
        if v_link_variant is null and v_link_addon is null then
          select v.id into v_link_variant from public.menu_item_variants v where v.id = app.try_uuid(v_ref) and v.item_id = v_item.id;
          if v_link_variant is null then
            select a.id into v_link_addon from public.addons a where a.id = app.try_uuid(v_ref) and a.restaurant_id = v_int.restaurant_id;
          end if;
        end if;
      end if;

      v_var_id := null;
      if v_link_variant is not null then
        select v.id, v.name, v.price_minor into v_var_id, v_var_name, v_var_price
        from public.menu_item_variants v where v.id = v_link_variant and v.item_id = v_item.id;
      end if;
      v_add_id := null;
      if v_link_addon is not null then
        select a.id, a.name, a.price_minor, g.kind, g.name into v_add_id, v_add_name, v_add_price, v_add_kind, v_add_group
        from public.addons a join public.addon_groups g on g.id = a.group_id
        where a.id = v_link_addon and a.restaurant_id = v_int.restaurant_id;
      end if;

      if v_var_id is not null and v_variant_id is null then
        v_variant_id := v_var_id;
        v_variant_name := v_var_name;
        v_unit := v_var_price;
      elsif v_add_id is not null and not (v_addon_rows @> jsonb_build_array(jsonb_build_object('addon_id', v_add_id))) then
        v_addon_sum := v_addon_sum + v_add_price * v_opt_qty;
        v_addon_rows := v_addon_rows || jsonb_build_object(
          'addon_id', v_add_id, 'kind', v_add_kind, 'group', v_add_group,
          'name', v_add_name || case when v_opt_qty > 1 then ' ×' || v_opt_qty else '' end,
          'price', v_add_price * v_opt_qty);
      else
        -- Not in the DineOS menu: the kitchen still sees it, it is not priced.
        v_extra := v_extra || ('+ ' || left(coalesce(v_opt ->> 'title', '?'), 60) || case when v_opt_qty > 1 then ' ×' || v_opt_qty else '' end);
        v_unmapped_options := v_unmapped_options || jsonb_build_object('ref', coalesce(v_ref, ''), 'title', left(coalesce(v_opt ->> 'title', ''), 80), 'item', v_item.name);
      end if;
    end loop;

    for v_opt in select value from jsonb_array_elements(case when jsonb_typeof(v_line -> 'options_to_remove') = 'array' then v_line -> 'options_to_remove' else '[]'::jsonb end)
    loop
      v_extra := v_extra || ('No ' || left(coalesce(v_opt ->> 'title', '?'), 60));
    end loop;

    if v_variant_id is null then
      select v.id, v.name, v.price_minor into v_variant_id, v_variant_name, v_unit
      from public.menu_item_variants v where v.item_id = v_item.id and v.is_default;
    end if;
    if v_unit is null then
      v_unit := coalesce(v_item.branch_price, v_item.price_minor);
    end if;

    v_instructions := nullif(left(trim(concat_ws(' · ', nullif(trim(coalesce(v_line ->> 'instructions', '')), ''),
                                                 nullif(array_to_string(v_extra, ', '), ''))), 300), '');

    select t.name, t.rate_bps, t.components, t.hsn_sac_code into v_tax
    from public.tax_rules t
    where t.restaurant_id = v_int.restaurant_id and t.is_active
      and (t.id = v_item.tax_rule_id or (t.is_default and not exists (
        select 1 from public.tax_rules t2 where t2.id = v_item.tax_rule_id and t2.is_active)))
    order by (t.id = v_item.tax_rule_id) desc
    limit 1;
    v_bps := coalesce(v_tax.rate_bps, 0);

    v_line_subtotal := (v_unit + v_addon_sum) * v_qty::integer;
    if coalesce(v_settings.prices_include_tax, false) then
      v_line_tax := app.inclusive_tax(v_line_subtotal, v_bps);
      v_line_total := v_line_subtotal;
    else
      v_line_tax := app.apply_bps(v_line_subtotal, v_bps);
      v_line_total := v_line_subtotal + v_line_tax;
    end if;

    insert into public.order_items (
      restaurant_id, branch_id, order_id, menu_item_id, variant_id, station_id, name_snapshot, variant_name_snapshot,
      quantity, unit_price_minor, addons_unit_minor, line_subtotal_minor, tax_rate_bps, tax_minor, line_total_minor,
      tax_snapshot, special_instructions
    ) values (
      v_int.restaurant_id, v_int.branch_id, v_order_id, v_item.id, v_variant_id, v_item.station_id, v_item.name, v_variant_name,
      v_qty::integer, v_unit, v_addon_sum, v_line_subtotal, v_bps, v_line_tax, v_line_total,
      case when v_tax.name is null then '{}'::jsonb
           else jsonb_build_object('name', v_tax.name, 'rate_bps', v_tax.rate_bps, 'components', v_tax.components, 'hsn_sac_code', v_tax.hsn_sac_code) end,
      v_instructions
    )
    returning id into v_order_item;

    insert into public.order_item_customizations (restaurant_id, order_item_id, addon_id, kind, group_name_snapshot, name_snapshot, unit_price_minor)
    select v_int.restaurant_id, v_order_item, (r ->> 'addon_id')::uuid, (r ->> 'kind')::public.addon_group_kind,
           r ->> 'group', r ->> 'name', (r ->> 'price')::bigint
    from jsonb_array_elements(v_addon_rows) r;

    v_subtotal := v_subtotal + v_line_subtotal;
    v_tax_total := v_tax_total + v_line_tax;
  end loop;

  -- Nothing is imported until every item is mapped (the whole import rolls back).
  if jsonb_array_length(v_unmapped_items) > 0 then
    raise exception 'unmapped_items' using detail = v_unmapped_items::text;
  end if;

  -- Delivery orders carry no dine-in service charge.
  update public.orders set
    subtotal_minor = v_subtotal,
    tax_minor = v_tax_total,
    service_charge_minor = 0,
    total_minor = v_subtotal + case when coalesce(v_settings.prices_include_tax, false) then 0 else v_tax_total end,
    estimated_ready_at = now() + make_interval(mins => coalesce(
      case when jsonb_typeof(v_details #> '{prep_time,estimated}') = 'number' and (v_details #>> '{prep_time,estimated}')::numeric between 1 and 240
           then round((v_details #>> '{prep_time,estimated}')::numeric)::integer end,
      v_settings.kitchen_delay_minutes, 20))
  where id = v_order_id;

  insert into public.kitchen_tickets (restaurant_id, branch_id, order_id, station_id)
  select distinct v_int.restaurant_id, v_int.branch_id, v_order_id, oi.station_id
  from public.order_items oi where oi.order_id = v_order_id;

  insert into public.order_status_history (restaurant_id, branch_id, order_id, from_status, to_status, actor_type, reason)
  values (v_int.restaurant_id, v_int.branch_id, v_order_id, null, 'placed', 'platform', v_channel_label || ' via UrbanPiper');

  select string_agg(distinct p ->> 'option', ', ') into v_payment
  from jsonb_array_elements(case when jsonb_typeof(p_payload #> '{order,payment}') = 'array' then p_payload #> '{order,payment}' else '[]'::jsonb end) p;

  insert into public.delivery_orders (
    restaurant_id, branch_id, integration_id, order_id, channel, external_order_id, channel_order_id, external_state,
    platform_subtotal_minor, platform_discount_minor, platform_charges_minor, platform_taxes_minor, platform_total_minor,
    platform_payable_minor, payment_option, customer_name, unmapped_options, payload
  ) values (
    v_int.restaurant_id, v_int.branch_id, v_int.id, v_order_id, v_channel, v_ext_id, v_channel_order_id,
    left(coalesce(v_details ->> 'order_state', 'Placed'), 40),
    app.major_to_minor(v_details -> 'order_subtotal'), app.major_to_minor(v_details -> 'discount'),
    app.major_to_minor(v_details -> 'total_charges'), app.major_to_minor(v_details -> 'total_taxes'),
    app.major_to_minor(v_details -> 'order_total'), app.major_to_minor(v_details -> 'payable_amount'),
    left(v_payment, 40), nullif(left(trim(coalesce(p_payload #>> '{customer,name}', '')), 120), ''),
    v_unmapped_options, app.strip_delivery_pii(p_payload)
  )
  returning id into v_delivery_id;

  -- Draft bill in POS & Billing, priced from the DineOS order.
  insert into public.invoices (restaurant_id, branch_id, bill_to_name, currency, prices_include_tax, notes, source)
  values (v_int.restaurant_id, v_int.branch_id,
          v_channel_label || ' order ' || coalesce(v_channel_order_id, v_ext_id),
          v_restaurant.currency, coalesce(v_settings.prices_include_tax, false),
          'UrbanPiper order ' || v_ext_id || coalesce(' · paid: ' || v_payment, ''), v_channel)
  returning id into v_invoice_id;

  insert into public.invoice_items (
    restaurant_id, invoice_id, order_item_id, description, quantity, unit_price_minor, discount_minor,
    tax_rate_bps, tax_minor, total_minor, tax_snapshot, is_complimentary
  )
  select v_int.restaurant_id, v_invoice_id, oi.id,
         case when coalesce(oi.variant_name_snapshot, '') <> '' then oi.name_snapshot || ' (' || oi.variant_name_snapshot || ')' else oi.name_snapshot end,
         oi.quantity, oi.unit_price_minor + oi.addons_unit_minor, oi.discount_minor,
         oi.tax_rate_bps, oi.tax_minor, oi.line_total_minor, oi.tax_snapshot, oi.is_complimentary
  from public.order_items oi
  where oi.order_id = v_order_id
  order by oi.created_at, oi.id;
  perform app.recalculate_invoice(v_invoice_id);

  update public.delivery_integrations set last_order_at = now() where id = v_int.id;

  if v_int.auto_accept then
    update public.order_items set status = 'accepted' where order_id = v_order_id and status = 'pending';
    update public.kitchen_tickets set status = 'accepted', accepted_at = now() where order_id = v_order_id and status = 'pending';
    perform app.recompute_order_status(v_order_id, 'platform');
  end if;

  return jsonb_build_object('order_id', v_order_id, 'order_number', v_order_number, 'invoice_id', v_invoice_id,
                            'unmapped_options', v_unmapped_options, 'duplicate', false);
end;
$$;

-- UrbanPiper order status webhook: platform cancellations and hand-over.
create or replace function public.apply_urbanpiper_status(p_integration uuid, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_do public.delivery_orders;
  v_order public.orders;
  v_state text := left(coalesce(p_payload ->> 'new_state', ''), 40);
  v_item record;
  v_reason text;
begin
  select * into v_do from public.delivery_orders
  where integration_id = p_integration and external_order_id = nullif(trim(p_payload ->> 'order_id'), '')
  for update;
  if v_do.id is null then
    return jsonb_build_object('ignored', true, 'reason', 'unknown_order');
  end if;
  if v_state = '' then
    raise exception 'invalid_payload' using detail = 'new_state';
  end if;
  update public.delivery_orders set external_state = v_state where id = v_do.id;

  select * into v_order from public.orders where id = v_do.order_id for update;
  -- Changes that came from the platform are not echoed back to it.
  perform set_config('app.delivery_inbound', 'on', true);

  if v_state = 'Cancelled' and v_order.status in ('placed', 'accepted', 'preparing', 'partially_ready', 'ready') then
    v_reason := left('Cancelled on ' || initcap(v_do.channel::text) || coalesce(': ' || nullif(trim(p_payload ->> 'message'), ''), ''), 200);
    for v_item in select id from public.order_items where order_id = v_order.id and status not in ('served', 'rejected', 'cancelled') and stock_deducted_at is not null
    loop
      perform app.reverse_stock(v_item.id);
    end loop;
    update public.order_items set status = 'cancelled' where order_id = v_order.id and status not in ('served', 'rejected', 'cancelled');
    update public.kitchen_tickets set status = 'cancelled' where order_id = v_order.id and status not in ('served', 'rejected', 'cancelled');
    update public.orders set status = 'cancelled', rejection_reason = v_reason, cancelled_at = now() where id = v_order.id;
    insert into public.order_status_history (restaurant_id, branch_id, order_id, from_status, to_status, actor_type, reason)
    values (v_order.restaurant_id, v_order.branch_id, v_order.id, v_order.status, 'cancelled', 'platform', v_reason);
  elsif v_state in ('Dispatched', 'Completed') and v_order.status in ('ready', 'partially_ready') then
    update public.order_items set status = 'served', served_at = now() where order_id = v_order.id and status = 'ready';
    update public.kitchen_tickets set status = 'served', bumped_at = now() where order_id = v_order.id and status = 'ready';
    perform app.recompute_order_status(v_order.id, 'platform');
  end if;

  perform set_config('app.delivery_inbound', 'off', true);
  return jsonb_build_object('ok', true, 'order_id', v_order.id, 'external_state', v_state);
end;
$$;

-- -----------------------------------------------------------------------------
-- Outbox: DineOS status changes -> UrbanPiper
-- -----------------------------------------------------------------------------
create or replace function app.delivery_order_status_changed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_do public.delivery_orders;
  v_inbound boolean := coalesce(current_setting('app.delivery_inbound', true), '') = 'on';
begin
  if new.source::text not in ('swiggy', 'zomato') or new.status = old.status then
    return null;
  end if;
  select * into v_do from public.delivery_orders where order_id = new.id;
  if v_do.id is null then
    return null;
  end if;

  if new.status in ('rejected', 'cancelled') then
    -- The unpaid draft bill goes with the order.
    delete from public.invoices inv
    where inv.status = 'draft'
      and inv.id in (select ii.invoice_id from public.invoice_items ii join public.order_items oi on oi.id = ii.order_item_id where oi.order_id = new.id)
      and not exists (select 1 from public.payments p where p.invoice_id = inv.id);
    if not v_inbound then
      insert into public.delivery_status_outbox (restaurant_id, branch_id, delivery_order_id, new_status, reason_code, message, extra)
      values (new.restaurant_id, new.branch_id, v_do.id, 'Cancelled', 'unspecified', left(coalesce(new.rejection_reason, 'Cancelled by the restaurant'), 200),
              case when v_do.external_state = 'customer_cancelled' and new.source::text = 'zomato'
                   then jsonb_build_object('accept_customer_cancellation', true) else '{}'::jsonb end)
      on conflict (delivery_order_id, new_status) do nothing;
    end if;
    return null;
  end if;

  if v_inbound then
    return null;
  end if;
  if new.status <> 'placed' then
    insert into public.delivery_status_outbox (restaurant_id, branch_id, delivery_order_id, new_status)
    values (new.restaurant_id, new.branch_id, v_do.id, 'Acknowledged')
    on conflict (delivery_order_id, new_status) do nothing;
  end if;
  if new.status in ('ready', 'served', 'completed') then
    insert into public.delivery_status_outbox (restaurant_id, branch_id, delivery_order_id, new_status)
    values (new.restaurant_id, new.branch_id, v_do.id, 'Food Ready')
    on conflict (delivery_order_id, new_status) do nothing;
  end if;
  return null;
end;
$$;
create trigger delivery_order_status_changed after update of status on public.orders
  for each row execute function app.delivery_order_status_changed();

-- New-order notification names the platform.
create or replace function app.orders_notify() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_where text := coalesce(app.table_label(new.table_id), initcap(replace(new.order_type::text, '_', ' ')));
begin
  if tg_op = 'INSERT' then
    perform app.notify(
      new.restaurant_id, new.branch_id, 'orders.view', 'order.new',
      case when new.source::text in ('swiggy', 'zomato')
           then 'New ' || initcap(new.source::text) || ' order #' || new.order_number
           else 'New order #' || new.order_number || ' · ' || v_where end,
      case new.source::text when 'qr' then 'Placed by the guest from the QR menu.'
                            when 'waiter' then 'Placed by a waiter.'
                            when 'swiggy' then 'Delivery order from Swiggy.'
                            when 'zomato' then 'Delivery order from Zomato.'
                            else 'Placed at the counter.' end,
      'order', new.id,
      jsonb_build_object('order_number', new.order_number, 'table_id', new.table_id, 'source', new.source));
  elsif new.status = 'ready' and old.status is distinct from 'ready' then
    perform app.notify(
      new.restaurant_id, new.branch_id, 'service.handle', 'order.ready',
      'Order #' || new.order_number || ' is ready · ' || v_where,
      case when new.source::text in ('swiggy', 'zomato')
           then 'Pack it for the ' || initcap(new.source::text) || ' rider.'
           else 'Pick it up from the kitchen and serve it.' end,
      'order', new.id,
      jsonb_build_object('order_number', new.order_number, 'table_id', new.table_id));
  end if;
  return null;
end;
$$;

-- -----------------------------------------------------------------------------
-- Grants
-- -----------------------------------------------------------------------------
revoke all on function app.major_to_minor(jsonb) from public, anon, authenticated;
revoke all on function app.strip_delivery_pii(jsonb) from public, anon, authenticated;
revoke all on function app.delivery_order_status_changed() from public, anon, authenticated;
revoke all on function public.save_delivery_integration(uuid, uuid, text, text, text, text, text, boolean, boolean) from public, anon;
revoke all on function public.set_delivery_webhook(uuid, text, text, text) from public, anon;
revoke all on function public.delivery_integration_credentials(uuid) from public, anon, authenticated;
revoke all on function public.resolve_delivery_webhook(text, text) from public, anon, authenticated;
revoke all on function public.log_delivery_webhook_event(uuid, text, text, text, text, jsonb, uuid) from public, anon, authenticated;
revoke all on function public.ingest_urbanpiper_order(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.apply_urbanpiper_status(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.save_delivery_integration(uuid, uuid, text, text, text, text, text, boolean, boolean) to authenticated;
grant execute on function public.set_delivery_webhook(uuid, text, text, text) to authenticated;
grant execute on function public.delivery_integration_credentials(uuid) to service_role;
grant execute on function public.resolve_delivery_webhook(text, text) to service_role;
grant execute on function public.log_delivery_webhook_event(uuid, text, text, text, text, jsonb, uuid) to service_role;
grant execute on function public.ingest_urbanpiper_order(uuid, jsonb) to service_role;
grant execute on function public.apply_urbanpiper_status(uuid, jsonb) to service_role;
