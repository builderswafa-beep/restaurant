# Database

The entire schema is in `supabase/migrations` (73 tables, 32 enums). Apply in filename order. `npm run db:types` regenerates the TypeScript types from these files using PGlite, so no live database is needed.

## Conventions

- `uuid` primary keys (`gen_random_uuid()`), `created_at` / `updated_at` (trigger `app.touch_updated_at`).
- Tenant rows carry `restaurant_id`; branch rows also carry `branch_id`, with composite FKs to keep both consistent.
- Money in integer minor units (`*_minor`), rates in basis points (`*_bps`).
- Ledgers (`audit_logs`, `stock_movements`, `loyalty_transactions`, `order_status_history`) are append-only: `app.prevent_mutation` blocks UPDATE/DELETE.
- Helper functions live in the private `app` schema; only deliberate RPCs are in `public`.

## Migrations

| File | Contents |
| --- | --- |
| `0001_foundation` | Extensions, all enums, helpers (`touch_updated_at`, `prevent_mutation`, `random_token`, `sha256_hex`) |
| `0002_tenancy_and_access` | `platform_admins`, `subscription_plans`, `profiles`, `restaurants`, `restaurant_settings`, `restaurant_subscriptions`, `feature_flags`, `branches`, `permissions`, `roles`, `role_permissions`, `staff_memberships`, `audit_logs`; `app.has_permission`, `app.is_member`, `app.is_platform_admin`, plan-limit triggers, audit triggers; permission catalogue (35 keys) and 9 system role templates |
| `0003_tables_and_sessions` | `dining_areas`, `restaurant_tables`, `table_qr_tokens` (hashed), `table_sessions` (one open per table), `table_session_guests` (hashed device tokens), `reservations` (GiST no-overlap) |
| `20261209000100_floor_plan`, `…0200_save_floor_plan` | 2D floor plan per branch on a 1200×800 canvas: `restaurant_tables.pos_x/pos_y` (top-left), `shape` (square/round/rectangle), `rotation`; `floor_plan_elements` (kitchen, entrance, cashier, bar, restrooms, walls, windows, …; RLS tables.view / tables.manage). `save_floor_plan(branch, tables, elements)` saves the whole plan in one transaction as the caller |
| `20261209000300_paid_bill_closes_bill_request` | Trigger on `invoices`: when the last outstanding bill of a table session becomes `paid`, its open bill requests are completed and the table status recalculated (tables no longer stay on "Bill requested" after paying) |
| `20261209000400_payment_alert_wording` | `payment.received` alerts for staff-recorded payments read "Payment recorded · INR 500.00 · Cash" instead of "Online payment received … via Manual" |
| `0004_menu` | `kitchen_stations`, `tax_rules` (GST components), `menus` + schedules, `menu_categories`, `menu_items` (with draft layer), branch overrides, variants, add-on groups, `allergens`, `food_media`, `food_3d_assets` |
| `0005_customers_and_orders` | `customers` (separate marketing/data consents), `orders` / `order_items` with price, tax and customization snapshots, `order_counters`, idempotency keys, `order_status_history`, `kitchen_tickets`, `service_requests` (dedupe index), `feedback`, `notifications`, `notification_reads` |
| `0006_billing_and_loyalty` | `invoices`, `invoice_items`, `invoice_counters`, `payments` (provider + idempotency uniqueness), `refunds`, `payment_webhook_events`, `cash_register_sessions`, `coupons`, `coupon_redemptions`, `invoice_discounts`, `loyalty_transactions` |
| `0007_inventory` | `ingredients`, `inventory_levels` (maintained by trigger from the de-duplicated `stock_movements` ledger), `recipes`, `recipe_ingredients`, `suppliers`, `purchase_orders`, `goods_receipts`, `stock_batches` (expiry), `stock_transfers` |
| `0008_platform_and_ops` | `staff_shifts`, `support_tickets`, `platform_announcements`, `rate_limits` + `rate_limit_hit()` (service role only), `create_restaurant()` RPC |
| `0009_row_level_security` | RLS on every table, generator `app.define_tenant_policies`, membership / restaurant / role guards |
| `0010_realtime_and_storage` | Realtime publication, guest broadcast triggers (`session:<realtime_channel>`), storage buckets and policies |
| `0011_staff_invitations` | `accept_staff_invitations()` |
| `20261207000100_menu_publish_guards` | Guards so only `menu.publish` changes live menu columns; other edits are staged in `pending_changes` |
| `20261207000600_billing_fixes` | Cumulative discount-approval limit, one use of a coupon per bill, per-customer coupon limit, coupon uses released on void |
| `20261207000300_food_3d` | 3D asset guards: GLB/USDZ only, path and extension checks, `menu.publish` to show or remove guest-visible models, test models never published |
| `20261207000200_ordering` | Money helpers (`app.apply_bps`, `app.inclusive_tax`), table/guest sessions, `place_order` and wrappers, order/ticket transitions, recipe stock deduction and reversal, service requests, `guest_session_state` |
| `20261207000700_data_api_grants` | Table and sequence grants to `authenticated` / `service_role` (new Supabase projects no longer add them); RLS still decides rows |
| `20261207000800_split_bill_fix` | `split_invoice_even` stores each share net of the original discount and recalculates it, so issuing or discounting a share no longer adds tax and service charge twice |
| `20261207000900_storage_delete_select` | SELECT on `storage.objects` for staff who may delete menu, 3D and branding files (Storage `remove()` needs it) |
| `20261208000100_loyalty_earn_redeem` | Loyalty program: `update_loyalty_config`, `set_invoice_customer`, `redeem_loyalty_points`; trigger `invoices_loyalty_sync` earns points when a bill with a customer is paid and takes them back on refunds; removing a points discount, voiding or fully refunding a bill returns spent points; new column `invoice_discounts.loyalty_points` |
| `20261208000200_phase7_hardening` | Phase 7 hardening: `check_restaurant_storage_quota()` per-plan quota measured from `storage.objects` sizes, online payment intent guard (`pending_payment_exists`, pending intents older than 30 minutes ignored), `food_media.file_size_bytes`, void-invoice/overpayment webhook safety, hot-query indexes |

## Key RPCs

| Function | Called by | Notes |
| --- | --- | --- |
| `create_restaurant(name, slug, branch_name, …)` | Onboarding | Creates restaurant, settings, trial subscription, first branch, per-restaurant copies of the role templates, owner membership and a default kitchen station. Self-serve requires the `platform.self_signup` flag; max 3 restaurants per user. |
| `accept_staff_invitations()` | Sign-in, auth callback, dashboard | Converts `invited` memberships whose email matches the caller's **confirmed** email into active memberships. |
| `rate_limit_hit(key, limit, window_seconds)` | Server (service key) | Fixed-window rate limiting for guest endpoints. |
| `open_guest_session`, `place_guest_order` (optional pay now/later + cash/card/UPI, stored on `orders.guest_pay_*`; "now" raises a bill request), `create_guest_service_request`, `guest_session_state`, `guest_feedback_state`, `submit_guest_feedback` (one review per device once the table has a paid bill, up to 12 h after closing). `guest_session_state` also returns `bill` (amount still due on issued bills) and `upi` (`restaurant_settings.upi_vpa`, INR only) for the guest Pay with UPI button, plus per order `pay_status` and `paid` (every live item on a paid invoice). `guest_report_payment` records the guest's answer on the pay-now screen (`orders.guest_pay_status`: `pending` = closed without paying, `claimed` = says paid) and notifies `service.handle` staff (`payment.pending` / `payment.claimed`) | Guest route handlers (service key only) | Identify the guest by the SHA-256 hash of the device cookie. Errors are stable codes (`item_unavailable`, `invalid_pin`, `guest_pending`, …) mapped to text in `src/lib/order-errors.ts`. |
| `place_staff_order(session, key, items, notes)` | Waiter workspace | `orders.manage`. Same server pricing as guest orders. |
| `open_table_session`, `close_table_session`, `set_guest_status` | Waiter workspace | `tables.sessions` (guest approval also `service.handle`). Close refuses while orders are in progress. |
| `set_order_status(order, action, reason)` | Orders board, KDS, waiters | accept/reject (`kitchen.update` or `orders.manage`), cancel (`orders.manage`), serve (`orders.manage` or `service.handle`). Reject/cancel need a reason and reverse deducted stock. |
| `set_ticket_status(ticket, status)`, `update_service_request(req, status)` | KDS / waiters | `kitchen.update` / `service.handle`. Order status is recomputed from items; stock is deducted on accept or ready per settings. |

## Roles

`create_restaurant` copies the 9 system templates (owner, admin, branch manager, kitchen manager, kitchen staff, waiter, cashier, inventory manager, accountant) into restaurant-owned roles. Restaurants can then customise permissions per role from **Staff → Roles and permissions**. The owner role always holds every permission and cannot be edited, deleted or granted by non-owners.

## Storage buckets

Object keys always start with `<restaurant_id>/`; policies derive the tenant from the path.

| Bucket | Public | Max size | Write permission |
| --- | --- | --- | --- |
| `menu-media` | yes | 8 MB, images | `menu.manage` |
| `food-3d` | yes | 50 MB, GLB/GLTF/USDZ + posters | `menu.manage` |
| `branding` | yes | 4 MB, images | `settings.manage` |
| `exports` | no | 50 MB, CSV/PDF | `reports.export` (read) |

## Testing

`tests/db` runs every migration inside PGlite with `tests/db/supabase-shim.sql` standing in for Supabase's `auth`, `storage` and `realtime` schemas, then exercises tenant isolation, RBAC, branch scoping, privilege escalation, plan limits, reservation overlaps, ledgers and invitations as different users.
