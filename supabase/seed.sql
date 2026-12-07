-- =============================================================================
-- DineOS · DEVELOPMENT SEED ONLY
-- Executed by `supabase db reset` against a LOCAL database. Never run this
-- against staging or production. Production plans are created by a platform
-- administrator from the Platform console (see DEPLOYMENT.md → Bootstrap).
-- =============================================================================

insert into public.subscription_plans
  (code, name, description, price_minor, currency, billing_interval, trial_days, max_branches, max_tables, max_staff, max_storage_mb, features, sort_order)
values
  ('dev-starter', 'Starter (dev)', 'Development plan', 0, 'INR', 'month', 30, 1, 25, 15, 2048,
    '{"qr_ordering":true,"kds":true,"pos":true,"inventory":false,"food_3d":false,"ai":false}', 1),
  ('dev-growth', 'Growth (dev)', 'Development plan', 0, 'INR', 'month', 30, 5, 200, 100, 10240,
    '{"qr_ordering":true,"kds":true,"pos":true,"inventory":true,"food_3d":true,"ai":false}', 2)
on conflict (code) do nothing;

insert into public.feature_flags (key, restaurant_id, enabled)
values ('platform.self_signup', null, true)
on conflict do nothing;
