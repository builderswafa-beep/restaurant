-- =============================================================================
-- DineOS · 0006 · Invoices, payments, refunds, webhooks, cash registers,
-- coupons, loyalty
-- Money: bigint minor units. Payments are only ever marked succeeded by trusted
-- server code (manual cash/card recording by authorised staff, or a verified
-- provider webhook) — never by a client-side response.
-- =============================================================================

create table public.invoice_counters (
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  fiscal_year   text not null, -- e.g. '2026-27'
  last_value    integer not null default 0,
  primary key (restaurant_id, fiscal_year)
);

create table public.cash_register_sessions (
  id                  uuid primary key default gen_random_uuid(),
  restaurant_id       uuid not null references public.restaurants (id) on delete cascade,
  branch_id           uuid not null,
  register_name       text not null default 'Main',
  status              public.cash_session_status not null default 'open',
  opened_by           uuid not null references auth.users (id),
  opened_at           timestamptz not null default now(),
  opening_float_minor bigint not null default 0 check (opening_float_minor >= 0),
  closed_by           uuid references auth.users (id),
  closed_at           timestamptz,
  expected_cash_minor bigint,
  counted_cash_minor  bigint check (counted_cash_minor >= 0),
  variance_minor      bigint,
  notes               text,
  foreign key (branch_id, restaurant_id) references public.branches (id, restaurant_id),
  unique (id, restaurant_id)
);
create unique index cash_register_sessions_open_key
  on public.cash_register_sessions (branch_id, register_name) where status = 'open';

create table public.invoices (
  id                    uuid primary key default gen_random_uuid(),
  restaurant_id         uuid not null references public.restaurants (id) on delete cascade,
  branch_id             uuid not null,
  table_session_id      uuid,
  customer_id           uuid,
  invoice_number        text, -- assigned at issue time (gap-free per fiscal year)
  status                public.invoice_status not null default 'draft',
  split_group_id        uuid, -- invoices produced by the same split share this id
  bill_to_name          text,
  bill_to_tax_id        text,
  currency              char(3) not null,
  subtotal_minor        bigint not null default 0 check (subtotal_minor >= 0),
  discount_minor        bigint not null default 0 check (discount_minor >= 0),
  service_charge_minor  bigint not null default 0 check (service_charge_minor >= 0),
  tax_minor             bigint not null default 0 check (tax_minor >= 0),
  rounding_minor        bigint not null default 0,
  total_minor           bigint not null default 0 check (total_minor >= 0),
  paid_minor            bigint not null default 0 check (paid_minor >= 0),
  refunded_minor        bigint not null default 0 check (refunded_minor >= 0),
  tax_breakdown         jsonb not null default '[]'::jsonb,
  prices_include_tax    boolean not null default false,
  issued_at             timestamptz,
  issued_by             uuid references auth.users (id),
  voided_at             timestamptz,
  voided_by             uuid references auth.users (id),
  void_reason           text,
  notes                 text,
  created_by            uuid references auth.users (id),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (id, restaurant_id),
  foreign key (branch_id, restaurant_id) references public.branches (id, restaurant_id),
  foreign key (table_session_id, restaurant_id) references public.table_sessions (id, restaurant_id),
  foreign key (customer_id, restaurant_id) references public.customers (id, restaurant_id) on delete set null (customer_id),
  check (status = 'draft' or invoice_number is not null)
);
create unique index invoices_number_key on public.invoices (restaurant_id, invoice_number) where invoice_number is not null;
create index invoices_session_idx on public.invoices (table_session_id);
create index invoices_branch_idx on public.invoices (branch_id, created_at desc);
select app.attach_updated_at('public.invoices');
create trigger audit_invoices after insert or update or delete on public.invoices
  for each row execute function app.audit_row();

create table public.invoice_items (
  id                uuid primary key default gen_random_uuid(),
  restaurant_id     uuid not null references public.restaurants (id) on delete cascade,
  invoice_id        uuid not null,
  order_item_id     uuid references public.order_items (id) on delete set null,
  description       text not null,
  hsn_sac_code      text,
  quantity          numeric(10,3) not null check (quantity > 0),
  unit_price_minor  bigint not null check (unit_price_minor >= 0),
  discount_minor    bigint not null default 0 check (discount_minor >= 0),
  tax_rate_bps      integer not null default 0,
  tax_minor         bigint not null default 0 check (tax_minor >= 0),
  total_minor       bigint not null check (total_minor >= 0),
  tax_snapshot      jsonb not null default '{}'::jsonb,
  is_complimentary  boolean not null default false,
  foreign key (invoice_id, restaurant_id) references public.invoices (id, restaurant_id) on delete cascade
);
create index invoice_items_invoice_idx on public.invoice_items (invoice_id);

create table public.coupons (
  id                  uuid primary key default gen_random_uuid(),
  restaurant_id       uuid not null references public.restaurants (id) on delete cascade,
  code                text not null check (code ~ '^[A-Z0-9_-]{3,30}$'),
  description         text,
  discount_type       public.discount_type not null,
  value               integer not null check (value > 0), -- bps for percentage, minor units for fixed
  max_discount_minor  bigint check (max_discount_minor > 0),
  min_order_minor     bigint not null default 0 check (min_order_minor >= 0),
  starts_at           timestamptz,
  ends_at             timestamptz,
  usage_limit         integer check (usage_limit > 0),
  per_customer_limit  integer check (per_customer_limit > 0),
  used_count          integer not null default 0 check (used_count >= 0),
  requires_customer   boolean not null default false,
  is_active           boolean not null default true,
  created_by          uuid references auth.users (id),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (id, restaurant_id),
  check (discount_type <> 'percentage' or value <= 10000),
  check (ends_at is null or starts_at is null or ends_at > starts_at)
);
create unique index coupons_code_key on public.coupons (restaurant_id, code);
select app.attach_updated_at('public.coupons');

create table public.invoice_discounts (
  id              uuid primary key default gen_random_uuid(),
  restaurant_id   uuid not null references public.restaurants (id) on delete cascade,
  invoice_id      uuid not null,
  coupon_id       uuid,
  discount_type   public.discount_type not null,
  value           integer not null check (value > 0),
  amount_minor    bigint not null check (amount_minor >= 0),
  reason          text,
  requires_approval boolean not null default false,
  approved_by     uuid references auth.users (id),
  approved_at     timestamptz,
  created_by      uuid references auth.users (id),
  created_at      timestamptz not null default now(),
  foreign key (invoice_id, restaurant_id) references public.invoices (id, restaurant_id) on delete cascade,
  foreign key (coupon_id, restaurant_id) references public.coupons (id, restaurant_id)
);

create table public.coupon_redemptions (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  coupon_id     uuid not null,
  customer_id   uuid,
  invoice_id    uuid not null,
  amount_minor  bigint not null check (amount_minor >= 0),
  created_at    timestamptz not null default now(),
  foreign key (coupon_id, restaurant_id) references public.coupons (id, restaurant_id),
  foreign key (invoice_id, restaurant_id) references public.invoices (id, restaurant_id) on delete cascade,
  unique (coupon_id, invoice_id)
);

create table public.payments (
  id                  uuid primary key default gen_random_uuid(),
  restaurant_id       uuid not null references public.restaurants (id) on delete cascade,
  branch_id           uuid not null,
  invoice_id          uuid not null,
  method              public.payment_method not null,
  provider            public.payment_provider not null default 'manual',
  status              public.payment_status not null default 'pending',
  amount_minor        bigint not null check (amount_minor > 0),
  tip_minor           bigint not null default 0 check (tip_minor >= 0),
  currency            char(3) not null,
  idempotency_key     text not null check (length(idempotency_key) between 8 and 100),
  provider_order_id   text,
  provider_payment_id text,
  reference           text, -- card terminal slip / UPI reference typed by cashier
  cash_session_id     uuid,
  received_by         uuid references auth.users (id),
  failure_reason      text,
  succeeded_at        timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (id, restaurant_id),
  unique (restaurant_id, idempotency_key),
  foreign key (invoice_id, restaurant_id) references public.invoices (id, restaurant_id),
  foreign key (cash_session_id, restaurant_id) references public.cash_register_sessions (id, restaurant_id),
  check (provider = 'manual' or method = 'online'),
  check (method <> 'cash' or provider = 'manual')
);
create unique index payments_provider_payment_key on public.payments (provider, provider_payment_id) where provider_payment_id is not null;
create unique index payments_provider_order_key on public.payments (provider, provider_order_id) where provider_order_id is not null;
create index payments_invoice_idx on public.payments (invoice_id);
create index payments_branch_idx on public.payments (branch_id, created_at desc);
select app.attach_updated_at('public.payments');
create trigger audit_payments after insert or update or delete on public.payments
  for each row execute function app.audit_row();

create table public.refunds (
  id                  uuid primary key default gen_random_uuid(),
  restaurant_id       uuid not null references public.restaurants (id) on delete cascade,
  payment_id          uuid not null,
  amount_minor        bigint not null check (amount_minor > 0),
  status              public.refund_status not null default 'pending',
  reason              text not null,
  idempotency_key     text not null,
  provider_refund_id  text,
  approved_by         uuid references auth.users (id),
  created_by          uuid references auth.users (id),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  foreign key (payment_id, restaurant_id) references public.payments (id, restaurant_id),
  unique (restaurant_id, idempotency_key)
);
select app.attach_updated_at('public.refunds');
create trigger audit_refunds after insert or update or delete on public.refunds
  for each row execute function app.audit_row();

-- Raw provider webhook events, de-duplicated by (provider, event_id).
-- Accessible only with the service role.
create table public.payment_webhook_events (
  id              uuid primary key default gen_random_uuid(),
  provider        public.payment_provider not null,
  event_id        text not null,
  event_type      text not null,
  payload         jsonb not null,
  signature_valid boolean not null,
  received_at     timestamptz not null default now(),
  processed_at    timestamptz,
  error           text,
  unique (provider, event_id)
);

create table public.loyalty_transactions (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  customer_id   uuid not null,
  kind          public.loyalty_kind not null,
  points        integer not null check (points <> 0),
  invoice_id    uuid,
  note          text,
  dedupe_key    text unique,
  created_by    uuid references auth.users (id),
  created_at    timestamptz not null default now(),
  foreign key (customer_id, restaurant_id) references public.customers (id, restaurant_id) on delete cascade
);
create index loyalty_transactions_customer_idx on public.loyalty_transactions (customer_id, created_at desc);
create trigger loyalty_transactions_immutable before update or delete on public.loyalty_transactions
  for each row execute function app.prevent_mutation();

-- Keep the customer's balance in sync with the ledger.
create or replace function app.apply_loyalty_transaction()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.customers
     set loyalty_points = loyalty_points + new.points
   where id = new.customer_id and restaurant_id = new.restaurant_id;
  return new;
end;
$$;
create trigger loyalty_transactions_apply after insert on public.loyalty_transactions
  for each row execute function app.apply_loyalty_transaction();
