# Project status

Last updated: 2026-12-07

## Phase overview

| Phase | Scope | Status |
| --- | --- | --- |
| 1 | Foundation: schema, RLS, auth, onboarding, dashboard shell, settings, branches, staff and roles, docs | **Done** (locally verified; not yet run against a live Supabase project) |
| 2 | Menu management + media uploads, tables and QR codes, customer QR menu | **Done** (locally verified) |
| 3 | `place_order` RPC, live orders, kitchen display, waiter workspace, realtime | **Done** (locally verified; not yet run against a live Supabase project) |
| 4 | 3D food library / AR viewer | **Done** (locally verified; needs real 3D models and a live Supabase project to see it working) |
| 5 | POS, invoices, payments (Razorpay/Stripe, webhook-verified) | **Done** (locally verified; online payments need Razorpay/Stripe keys) |
| 6 | Inventory, purchasing, reservations, customers, loyalty, coupons, analytics, reports | **Done** (locally verified) |
| 7 | Platform console (`/platform`), security review | **Done** (migration `20261208000200_phase7_hardening.sql` reviewed, corrected and applied live 2026-12-07; no platform admin exists yet) |
| 8 | End-to-end tests, performance, launch hardening | **Done** (smoke E2E verified; full live service-loop E2E gated on `E2E_LIVE=1` staging creds) |

## Implemented (Phase 1)

- **Database**: 11 migrations, 73 tables, 32 enums, RLS on every table, permission catalogue (35 keys), 9 role templates, plan limits, audit log, realtime broadcast triggers, storage buckets. See DATABASE.md.
- **Auth**: sign up, sign in, forgot/reset password, change password, auth callback (PKCE `code` and `token_hash` links), invitation acceptance on sign-in.
- **Onboarding**: `/onboarding` creates a restaurant through `create_restaurant()`.
- **Dashboard shell**: restaurant picker, permission-filtered collapsible sidebar, branch switcher, theme toggle, unread notification count.
- **Overview**: KPIs from live queries (revenue, orders, AOV, tables, pending payments, prep time, rating).
- **Restaurant settings** (`/settings`, `settings.manage`): profile, branding colours, currency, time zone, language, tax number; operations (guest ordering rules, tax-inclusive pricing, service charge, kitchen delay, numbering prefixes, receipt text).
- **Branches** (`/branches`): list with plan usage; create/edit and activate/deactivate with `branches.manage`; last active branch cannot be deactivated.
- **Staff and permissions** (`/staff`, `staff.view`): members list; invite by email (membership insert under RLS, email via Supabase admin invite when `SUPABASE_SECRET_KEY` is set); change role/branch; deactivate/reactivate; revoke pending invitations; role × permission matrix (`roles.manage`), owner role locked.
- **Landing page** at `/`.
- **Docs**: README, ARCHITECTURE, DATABASE, SECURITY, DEPLOYMENT, `.env.example`.
- Unbuilt modules stay hidden from the sidebar (`ready: false` in `src/features/dashboard/nav.ts`).

## Implemented (Phase 2)

- **Menu publish guards** (migration `20261207000100_menu_publish_guards.sql`): status changes need `menu.publish`; staff with only `menu.manage` cannot change live columns of a published item (edits are staged in `pending_changes`); variant/add-on prices and branch price overrides are guarded the same way. 8 PGlite tests.
- **Categories** (`/categories`): create, edit, hide, reorder, delete (only when empty).
- **Menu items** (`/menu`, `/menu/new`, `/menu/[itemId]`): list with status filters, search and category filter; full editor (price, compare-at, diet, vegan/gluten-free, spice, prep time, portion, calories, max quantity, highlights, kitchen station, tax rule, allergens, option groups, variants); save as draft or publish; staged edits with apply/discard; publish/unpublish/archive/restore; restaurant-wide sold-out switch; per-branch pause (`menu.availability`); delete only for never-published drafts.
- **Photos**: browser resizes to ≤1600 px WebP (strips EXIF), uploads to the `menu-media` bucket under `<restaurant_id>/items/<item_id>/`, server action records `food_media` (max 8 per item), cover photo, alt text, delete (also removes the stored object).
- **Option groups** (`/menu/options`): add-ons, choices and removals with min/max selection and per-option prices/availability.
- **Taxes** (Settings → Taxes): GST-style rules with components (e.g. CGST + SGST), HSN/SAC code, default rule, activate/deactivate.
- **Tables and QR codes** (`/tables`): dining areas, tables (single and bulk), enable/disable, QR generation/regeneration, printable QR sheet (`/tables/print`).
- **Guest QR menu** (`/menu/<restaurantSlug>/<token>`): validates the token, table, branch and restaurant status with the admin client; per-IP rate limit; published items only, branch price/availability overrides applied; search, veg-only filter, category jump links, item detail sheet with variants, options, allergens. Phase 3 added the cart and ordering (below). `noindex`, `no-referrer`.

## Implemented (Phase 3)

- **Ordering database layer** (migration `20261207000200_ordering.sql`), all `SECURITY DEFINER` with explicit permission checks:
  - `place_order` (internal) prices every line on the server: published item, active category, branch price/sold-out overrides, variant (default when omitted), add-ons limited to the item's linked option groups with min/max, max quantity, instructions only where allowed. Tax uses the item's rule or the default rule (inclusive or exclusive), then the service charge. Idempotency key per session; gap-free daily order numbers per branch (`prefix` + 3 digits); one kitchen ticket per station; status history.
  - Wrappers: `place_guest_order` (service role only, approved guests), `place_staff_order` (`orders.manage`, source `waiter`).
  - Sessions: `open_table_session` (optional 4-digit join PIN), `open_guest_session` (service role; rejoin by device token, PIN check, waiter approval when the restaurant requires it), `close_table_session` (refuses while orders are still in progress).
  - Transitions: `set_order_status` (accept / reject / cancel with reason / serve), `set_ticket_status` (accept → preparing → ready, recall). The order status is derived from its items; the table status is derived from the session.
  - Stock is deducted from recipes on accept or on ready (restaurant setting) with a dedupe key, and reversed on reject/cancel.
  - Service requests (call waiter, water, cutlery, help, bill) with de-duplication; `guest_session_state` for the guest page.
  - 16 PGlite tests (pricing, idempotency, numbering, overrides, kitchen flow and stock, cancel reversal, PIN, approval, staff orders, grants).
- **Guest ordering** on the QR page: httpOnly device cookie (only its SHA-256 hash is stored), join with optional PIN, cart saved per table in the browser, item configurator (variants, options, instructions, quantity), order submission with an idempotency key, "My orders" with live status, service requests. API routes under `/api/public/` check JSON + same-origin and are rate limited per IP, per table and per guest. Live updates come from the session's broadcast channel, with polling and refetch on reconnect as a fallback.
- **Live orders** (`/orders`, `orders.view`): New / In the kitchen / Ready / Done today columns; accept, reject or cancel (with reason), serve; delay highlighting.
- **Kitchen display** (`/kitchen`, `kitchen.view`): tickets per station with filter, timers, accept / start / ready / recall, sound alert for new tickets, full screen, recently-ready list.
- **Kitchen stations** (`/menu/stations`): create, edit, colour, branch, hide.
- **Waiters** (`/waiters`, `service.handle`): floor grid coloured by table status; open a table (shows its PIN); take an order from the live menu (prices calculated by the server); close a table; service requests (on my way / done); approve or reject new phones; new and ready orders.
- Staff screens subscribe to branch-filtered `postgres_changes` (RLS applies), refresh on reconnect, and poll as a fallback; the header shows the connection state.

## Implemented (Phase 4)

- **3D guard rules** (migration `20261207000300_food_3d.sql`): only GLB and USDZ; the file must sit under `<restaurant>/items/<item>/` with the matching extension; showing a model to guests, or deleting one guests can see, needs `menu.publish`; a non-publisher who changes a published model hides it until a publisher re-approves it; turning a model off hides it; test/placeholder models (`is_dev_asset`) can never be shown to guests. 6 PGlite tests.
- **3D Food Library** (`/food-3d`, `menu.view`; editing needs `menu.manage`): every dish with its model status, search and filters (with / without a model / visible to guests). Per dish: live 3D preview; upload GLB (all devices) and optional USDZ (iPhone/iPad AR) straight to the `food-3d` bucket; files are checked in the browser and again on the server by reading the file header (GLB magic, version 2, declared length; USDZ zip signature); scale and rotation with live preview; AR on/off; capture the current view as the loading poster; show/hide for guests; delete (removes the stored files). The item editor links to the dish's 3D page.
- **Guest 3D/AR viewer**: dishes with a published model show a "3D" badge and a "View in 3D and on your table" button. The viewer is Google's `model-viewer` web component (three.js), loaded only when a guest opens a model; AR uses WebXR or Scene Viewer on Android and Quick Look on iOS (when a USDZ is uploaded), at real-world size. Only published, enabled, non-test models are ever sent to guests.
- No placeholder or generated food models are shipped; the library is empty until the restaurant uploads real models.

## Implemented (Phase 5)

- **Billing database layer** (migration `20261207000400_billing.sql`), all `SECURITY DEFINER` with explicit permission checks:
  - **Cash registers** (`cash.manage`): `open_cash_register` and `close_cash_register` (reconciles opening float + cash payments − cash refunds and records variance).
  - **Invoices & numbering** (`billing.manage`): `create_session_invoice`, `create_order_invoice`, `place_pos_order` (walk-in/takeaway counter POS), `issue_invoice` (gap-free per-fiscal-year `invoice_counters` like `INV-2026-27-0001`), `split_invoice_even` (2–12 ways with exact minor-unit remainder distribution), `void_invoice` (unpaid only, with reason).
  - **Discounts & coupons** (`billing.discount`, `billing.approve_discount`): `apply_invoice_discount` (percentage, fixed, or active coupon validation), `approve_invoice_discount` (required for manual discounts > 20%), `remove_invoice_discount`.
  - **Payments & refunds** (`billing.manage`, `billing.refund`): `record_manual_payment` (cash/card/UPI/other, idempotent, auto-links cash to open register, prevents overpayment), `create_online_payment_intent` (service role), `apply_verified_webhook_payment` (service role, deduplicated by `(provider, event_id)`), `record_refund` (partial/full).
  - **Table closing**: `close_table_session` now requires all open invoices to be settled and all non-cancelled, non-complimentary order items to be covered by a `paid` invoice (`unpaid_bill` error otherwise); `app.refresh_table_status` sets `payment_pending` when an issued/partially-paid invoice is open.
  - 4 PGlite DB tests (`tests/db/billing.test.ts`) + 2 webhook signature unit tests (`tests/unit/payment-webhooks.test.ts`).
- **Payment provider adapters & webhooks**:
  - `src/lib/payments/razorpay.ts` and `src/lib/payments/stripe.ts` (server-only `fetch` + `timingSafeEqual` HMAC-SHA256 verification).
  - Webhook routes `/api/webhooks/razorpay` and `/api/webhooks/stripe` (raw body signature verification, idempotent DB application).
  - Staff online payment initiation route `/api/pos/payments`.
- **POS & Payments screens**:
  - **POS and Billing** (`/dashboard/[slug]/pos`, `billing.view`): cash register open/close bar, active tables list, Takeaway POS cart + instant order/bill creation, invoice breakdown, discounts/coupons, even bill splitting, issue/void, printable receipt modal, manual payment collection, and online payment link initiation (when Razorpay/Stripe keys are configured).
  - **Payments** (`/dashboard/[slug]/payments`, `billing.view`): recent invoices & payments ledger with status/search filters, summary totals, refunds (`billing.refund`), and cash register session history.

## Implemented (Phase 6)

- **Operations & loyalty RPCs** (migration `20261207000500_ops_and_loyalty.sql`), all `SECURITY DEFINER` with permission checks:
  - `create_purchase_order` & `receive_purchase_order` (`purchasing.manage` / `inventory.manage`): creates POs, logs goods receipts, creates `stock_batches` with optional expiry dates, and appends idempotent `purchase_receipt` rows to `stock_movements`.
  - `create_stock_transfer` & `receive_stock_transfer` (`inventory.manage`): multi-branch stock transfers with `transfer_out` and `transfer_in` ledger entries.
  - `adjust_loyalty_points` (`customers.manage`): atomic earn/redeem/adjust/expire ledger entries with negative-balance protection (`insufficient_points`).
  - 4 PGlite DB tests (`tests/db/ops-loyalty.test.ts`).
- **Inventory & Suppliers** (`/inventory`, `/suppliers`): stock levels with low-stock alerts, manual adjustments/wastage/opening stock, dish-to-ingredient recipes, branch transfers, movement ledger, vendor management, purchase orders, and goods receiving.
- **Reservations, Customers, Loyalty, Coupons** (`/reservations`, `/customers`, `/loyalty`, `/coupons`): table bookings with DB-level overlap protection (`reservations_no_overlap`), customer directory with consent tracking, loyalty points ledger, and promo coupons.
- **Analytics & Reports** (`/analytics`, `/reports`): 30-day live sales KPIs, top dishes, payment method breakdown, daily revenue trend, and CSV exports for invoices, payments, and stock movements.

## Verification results (2026-12-07, this machine, after Phase 6)

| Check | Result |
| --- | --- |
| `npm install` | OK (peer warning: `eslint-plugin-react` declares eslint ≤ 9; harmless) |
| `npm run db:types` | OK — 73 tables, 32 enums, 34 functions |
| `npm run typecheck` | Pass |
| `npm run lint` | Pass (0 problems) |
| `npm test` | Pass — 14 files, 111 tests (Phase 6 review added 14 billing-rule and 6 inventory/loyalty DB tests); 112 after the split-bill test; 118 after the loyalty tests |
| `npm run build` | Pass — all data routes are Partial Prerender (◐) |
| Production server smoke test | `/` renders; `/orders`, `/kitchen`, `/waiters`, `/food-3d` show the configuration screen without env (expected); `/api/public/session` returns 401 without a guest cookie, 422 for an invalid token, 403 for a cross-site `POST /api/public/orders` |

Fixes made while verifying: stale route types (typecheck now runs `next typegen` first), `{}` type emitted for no-arg RPCs, `setState` in effect (sidebar now uses `useSyncExternalStore`), `watch()` → `useWatch`, Cache Components prerender errors (added `loading.tsx` boundaries and a request-time config check), removed unused `clsx` / `tailwind-merge`.

## Live Supabase project (2026-12-07)

- Project in Tokyo (Postgres 17), connected through the session pooler (the direct host is IPv6-only). All 18 migrations applied and recorded in `supabase_migrations.schema_migrations`. Checked: 73 tables, all with RLS; no anon table grants; 4 storage buckets; 13 realtime tables; 35 permissions; 9 role templates.
- Bootstrapped: a free `starter` test plan (₹0, 14-day trial, 1 branch, 25 tables, 15 staff; real pricing still to be decided) and `platform.self_signup` on.
- **Fix: Data API grants** (migration `20261207000700_data_api_grants.sql`). New Supabase projects no longer grant table privileges to `authenticated`/`service_role`, so every PostgREST read failed and a newly created restaurant showed 404. The migration grants table and sequence access to those two roles (RLS still decides rows; `anon` gets nothing) and sets the same default for future tables. The PGlite shim (`tests/db/supabase-shim.sql`) now copies the new Supabase defaults, so the DB tests fail if a migration forgets these grants.
- **Fix: prerender clock error.** Every dashboard route logged "`Date.now()` while prerendering" because the Supabase auth client reads the clock when it loads the session. `getSupabaseServerClient()` now calls `await connection()` first.
- Verified signed in as the owner on the production build: sign-up, sign-in, creating a restaurant (owner membership + trialing starter subscription), and all 25 dashboard routes return 200 with live data (empty states where nothing exists yet) and no server errors.
- **Full service loop verified on the live project** (owner account, production build): create a category and a published item → add table T1 → open its QR link as a guest → order 2 items (₹498, priced on the server) → ticket appears on the kitchen display → Accept / Start / Ready update live on the kitchen screen and on the guest's order panel → mark served → open the cash register → generate and issue the bill (INV-2026-27-0001) → record a cash payment → close the table. Analytics then shows ₹498 gross sales, the top dish and the cash payment. No server errors.
- **Fix: POS hid tables without a dining area.** The POS query inner-joined each table's dining area, so a table with no area (allowed) never appeared in the POS and its orders could not be billed. The area is now an optional join.
- **Fix: paid bills reappeared as unbilled.** The POS loaded only draft, issued and partially paid invoices, so once a table's bill was paid its items showed as unbilled again with a "Generate Bill" button. It now also loads the paid invoices of tables that are still open (the same rule as the billing RPCs: only void or refunded invoices release items), so the table shows "Settled" with the paid bill and its receipt.

### Remaining flows tested on the live project (2026-12-07)

All passed after the fixes below; `npm run check` (14 files, 112 tests) and `npm run build` pass, and the production server logged no errors.

| Flow | Result |
| --- | --- |
| Option groups and variants | "Extra cheese +₹40" and Half ₹149 / Full ₹249; guest order of Half + cheese priced ₹189 by the server |
| Menu photo upload / delete | Upload shows on the guest menu; delete now also removes the file from storage (fix below) |
| Waiter workspace | Guest "Water" request appears live; On my way → Done; waiter-placed order reaches the kitchen |
| Discounts | 10% staff discount ₹438 → ₹394.20 |
| Split bill | Split in 2 → ₹197.10 each; shares keep their total when issued (fix below) |
| Coupons | TEST5 (5%) on a share → ₹9.86; usage count and redemption row consistent |
| Card payment + partial refund | ₹50 refund recorded on the Payments page |
| Cash register | Expected ₹1,685.24 = counted, variance 0 |
| Takeaway | Order → kitchen ticket → INV paid by UPI |
| Inventory / suppliers | Ingredient, supplier, purchase order received (+1000 g); recipe 100 g deducted when the order was accepted (`on_accept` policy) |
| Reservations | Booking created; an overlapping booking on the same table is blocked |
| Customers / loyalty | Customer created; manual +50 points adjustment |

Fixes made during this pass:

- **Split bills double-charged tax and service charge** (migration `20261207000800_split_bill_fix.sql`). Each share was stored with the pre-tax subtotal but a line already including tax, so issuing a ₹115.00 share recalculated it to ₹131.50; a coupon on a share also used the stale pre-discount subtotal. Shares are now stored net of the original discount and recalculated on creation. New DB test in `tests/db/billing-rules.test.ts`.
- **Storage files were left behind on delete** (migration `20261207000900_storage_delete_select.sql`). Supabase Storage needs SELECT as well as DELETE on `storage.objects`; staff with `menu.manage` / `settings.manage` now get SELECT on their own restaurant's files. Public reads are unchanged.
- **Dropdowns that looked selected but were empty**: Create PO ("Select a supplier…"), recipe / stock-movement ingredient pickers and the loyalty customer picker kept `""` when their list loaded after mount. They now fall back to the first option. Supplier and PO form labels are linked to their inputs.

Gaps found, not fixed yet:

- Waiter order composer: the footer overflows the sheet on the left; the button reads "Send 1 items".
- Guest "My orders" sheet: the X button does not close it (Escape does).
- Kitchen tickets for takeaway show "No table" instead of "Takeaway".
- Guest menu card shows the base price (₹249) even when the item has sizes; split-bill tabs are labelled "Bill #1" for share 2/2.
- Several ops dialogs (reservations, customers, ingredient, coupon) have labels not linked to inputs; the discount-row delete button has no accessible name.
- The guest page polls `/api/public/session` frequently; after the first Accept the kitchen screen once missed a refresh (later updates arrived live).
- One orphaned file from before the storage fix remains in `menu-media` (`6c708664-…/items/69830644-…/8a4792e1-….webp`); delete it in the Supabase dashboard.
- Test data is still in the `demos` restaurant (Test Starters / Test Paneer Tikka, TEST5 coupon, T1 with open orders, INV-2026-27-0001…0004, a customer, supplier, PO, ingredient and reservation).

### Loyalty earn and redeem (2026-12-08)

Migration `20261208000100_loyalty_earn_redeem.sql` (applied live) turns the display-only loyalty settings into a working program:

- **Program settings** on the Loyalty page (needs `settings.manage`): on/off, points per ₹1 paid (up to 2 decimals), value of one point, minimum points per redemption. The page shows the effective cashback (e.g. 1 pt per ₹1 at ₹0.05 a point = 5%). RPC `update_loyalty_config`.
- **Link a customer to a bill** in POS (search by name, phone or email; needs `billing.manage` and `customers.view`). RPC `set_invoice_customer`; works on draft, issued and part-paid bills.
- **Earning**: when a bill with a customer becomes paid (cash, card, UPI, online webhook or a ₹0 bill), the customer earns floor(total × rate) points, once per bill. Partial and full refunds take back the same share of those points, never below a zero balance.
- **Redeeming** on a draft bill: points become a fixed discount worth points × point value, at most what is left on the bill, one redemption per bill. Removing the discount, voiding the bill or refunding it in full gives the points back. Points discounts don't count towards the 20% staff-discount approval limit. The customer can't be changed while points are redeemed on the bill.
- 6 new DB tests in `tests/db/billing-rules.test.ts`.
- Verified live (production build): enabled at 1 pt per ₹1, ₹0.05 a point, minimum 20 → takeaway bill ₹249 → linked Test Customer (50 pts) → redeemed 40 pts (₹2.00 off, total ₹247.00) → issued INV-2026-27-0005 → paid by UPI → the customer earned 247 points (50 − 40 + 247 = 257). No server errors.
- Not covered yet: points spent on a bill that is later split stay with the split shares (voiding one share doesn't return them); points don't expire (the `expire` kind exists but nothing creates it); guests can't see their balance on the QR menu.

## Not yet verified

- Supabase email templates (DEPLOYMENT.md §3) and auth URL settings still need to be set in the Supabase dashboard (sign-up confirmation links opened in a different browser do not sign the user in; signing in at `/login` afterwards works).
- Not yet exercised on the live project: 3D uploads (need a real GLB), online payments (no Razorpay/Stripe keys yet), staff invitations (depend on the email templates above), stock transfers (the starter plan allows one branch).

## Blockers / needed from the owner

- **Rotate the Supabase secret key and database password** — both were shared in chat while connecting the project.
- **Plan pricing** — business decision; plans are created by SQL (DEPLOYMENT.md §2) until the platform console exists.
- **Razorpay / Stripe keys** — needed in Phase 5.
- **Real food photos / 3D models** — needed to see Phases 2 and 4 with content (the app works without them; it never shows placeholder food). 3D models: one GLB per dish (glTF 2.0, real-world size in metres, ideally under 10 MB), plus a USDZ for iPhone AR.

## Known limitations

- Payment webhooks now reject unsigned requests before any database write (fixed during the Phase 6 review); only signed events are stored in `payment_webhook_events`.
- A verified payment that succeeds for an invoice that was voided in the meantime still marks the invoice paid (`apply_verified_webhook_payment` does not check for `void`). Decide how to handle it (flag for refund, for example) before going live.
- Billing fixes from the Phase 6 test pass (migration `20261207000600_billing_fixes.sql`): staff discounts are checked against the 20% approval limit in total, so several small discounts can no longer skip manager approval; a coupon applies to a bill only once; `per_customer_limit` is enforced; voiding a bill releases its coupon uses.
- Two online payment intents for the same invoice can both be captured, because pending intents are not counted against the balance and `apply_verified_webhook_payment` does not check for overpayment. The invoice's `paid_minor` can then exceed its total. Decide how to handle it (refund the extra, or block a second intent while one is pending) before going live.

- Staff list shows the invited email; profile names of other users are not readable under RLS by design.
- `supabase/config.toml` is not committed; run `npx supabase init` before using the local Supabase CLI.
- Closing a table does not create a bill yet; invoices and payments come with Phase 5 (the close dialog says so).
- Ordering is blocked only by the branch's "closed" override; opening hours are not enforced yet.
- Guest and staff realtime have been tested only by type checks and the database broadcast shim, not against Supabase Realtime.
- Ordering, guest-session and stock behaviour is verified only in PGlite, not against a real Supabase project.
- The 3D viewer and AR have not been seen working: there is no real model to load and no Supabase project. Models using Draco or KTX2 compression make `model-viewer` fetch its decoders from Google's CDN (relevant to the Phase 7 CSP).

## Implemented (Part A UI/UX Redesign & Bug Fixes, 2026-12-07)

- **Design tokens & shared components**: Refined warm-neutral light/dark surface and semantic status tokens in `src/app/globals.css`, wrapped `Providers` in `<MotionConfig reducedMotion="user">`, upgraded `Logo`, `PageHeader`, `StatTile`, `EmptyState`, and added `StatusBadge`, `ConfirmDialog`, and `<Money />`.
- **Guest QR menu**: Redesigned hero card, search/veg filter bar, and item cards with `font-display` (Poppins); item cards and detail sheet now show `from <lowest variant price>` when variants exist; fixed `SheetContent` close button (`z-20`, `type="button"`) so the "My orders" X button always closes; reduced `/api/public/session` polling when Realtime is connected (`60s` active / `180s` idle, falling back to `15s` / `60s` if disconnected).
- **Dashboard, Kitchen, Waiter, Orders**: Updated Overview empty state with real links; upgraded Kitchen Display readability from 2 m away with `44px+` touch targets and replaced `"No table"` with `"Takeaway"` in both KDS and `OrdersBoard`; fixed Waiter `OrderComposer` footer overflow using flex layout instead of `fixed` positioning and fixed `"Send 1 items"` pluralization.
- **POS & Ops**: Updated split-bill tabs to `Share 1/N`, `Share 2/N` (or invoice number once issued); linked `<Label htmlFor>` to inputs across Reservations, Customers, Coupons, Inventory, Suppliers, and Loyalty; added accessible `<figure>` + Table view toggle to `AnalyticsView`.
- **Landing page**: Upgraded `src/app/page.tsx` hero and module cards.

## Implemented (Phase 7 & 8, 2026-12-07)

- **Platform console (`/platform`)**: Restricted to `app.is_platform_admin()` (`404` otherwise); manages restaurants (suspend/reactivate), subscription plans (create/edit), global feature flags, platform announcements, support tickets, and audit logs.
- **Migration `20261208000200_phase7_hardening.sql`** (applied to the live project 2026-12-07):
  - `check_restaurant_storage_quota()` enforces per-plan `max_storage_mb` on photo and 3D uploads, measured from the real file sizes in `storage.objects` (all three buckets) rather than sizes reported by the browser. Uploads are refused if the check fails.
  - `create_online_payment_intent()` blocks a second online payment while one started in the last 30 minutes is still pending (`pending_payment_exists`). Older pending intents (abandoned checkouts) no longer block a retry; if one is captured late, the webhook flags it as an overpayment to refund.
  - `apply_verified_webhook_payment()` leaves voided invoices as `void` and caps `paid_minor` on overpayments while recording the payment for refund reconciliation (`void_invoice_needs_refund` / `overpayment_needs_refund`).
  - Hot-query indexes on `orders`, `invoices`, `payments`, and `audit_logs`.
- **Review fixes before applying (2026-12-07)**: the first version counted browser-reported sizes (spoofable, and existing photos counted as 0), let one abandoned checkout block online payment for that bill forever, did not update the table or guest screen when an overpayment completed a bill, and dropped `invoice_id` from the webhook result. All four are fixed in the migration; the quota and 30-minute tests are in `tests/db/phase7-hardening.test.ts` (122 tests pass).
- **To use `/platform`**: add your user to `public.platform_admins` in the Supabase SQL editor (no platform admin exists yet; everyone else gets a 404).
- **Known minor issue**: when the connection drops, the guest page's session refresh throws an unhandled promise rejection in the browser console (no visible effect).
- **CSP & Security**: Added `Content-Security-Policy` (allowing Supabase `https`/`wss`, Razorpay, Stripe, and `https://www.gstatic.com` Draco/KTX2 decoders for `model-viewer`) and security headers in `next.config.ts`; updated `SECURITY.md` with the Phase 7 audit.
- **Launch hardening & E2E**: Added `/api/health`, `playwright.config.ts`, `tests/e2e/smoke.spec.ts`, `tests/e2e/service-loop.spec.ts`, and pre-launch checklist in `DEPLOYMENT.md`.
