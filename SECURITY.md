# Security

## Principles

1. **The database is the security boundary.** Row Level Security is enabled on every table; the `anon` role can read nothing. UI checks and server-action checks are conveniences on top.
2. **The server decides prices.** Clients send item ids and quantities only. Prices, taxes, modifiers, discounts and totals are recomputed in Postgres when an order or invoice is created.
3. **No secrets in the browser.** Only `NEXT_PUBLIC_*` values reach client bundles. Server-only modules import `server-only`, so importing them from a Client Component fails the build.
4. **Least privilege.** 35 permission keys, per-restaurant roles, optional branch scoping.

## Controls in place

| Area | Control |
| --- | --- |
| Session | `getClaims()` verifies the JWT signature on every request (proxy and server). `getSession()` is never trusted alone. |
| Tenant isolation | RLS on every table via `app.has_permission` / `app.is_member`; composite tenant FKs; tested in `tests/db/tenancy-rls.test.ts`. |
| Privilege escalation | `app.guard_membership_change`: only owners grant or alter owner memberships; nobody changes their own membership; branch-limited managers cannot grant restaurant-wide access. `app.guard_restaurant_update`: tenants cannot change status, ownership or custom domain. Owner role flag is immutable. |
| Existence leaks | Missing access to a restaurant returns 404, not 403. Sign-in errors don't reveal whether an email exists; password reset always reports success. |
| Open redirects | `safeNextPath()` only allows same-origin relative paths for `?next=`. |
| Invitations | Accepted only for the user whose **confirmed** email matches; expire after 14 days; revocable. |
| Plan limits | Enforced in triggers with an advisory lock so concurrent inserts can't exceed the limit. |
| Storage quotas | `check_restaurant_storage_quota()` enforces per-plan `max_storage_mb` using the real object sizes in `storage.objects` for the restaurant's folder (menu-media, food-3d, branding), so a client cannot under-report sizes. Checked after upload; over-quota files are deleted and the upload is refused, also when the check itself fails. |
| Audit | Inserts/updates/deletes on restaurants, settings, branches and memberships are written to `audit_logs`, which cannot be updated or deleted. |
| Error messages | `describeDbError()` maps Postgres errors to safe messages; raw SQL errors never reach users. |
| QR tokens | 192-bit random, stored as plain locators (only `tables.manage` staff and the service role can read them), regenerable per table (old token revoked). The guest page is `noindex`, `no-referrer` and rate-limited per hashed IP. Guest devices are identified by an HTTP-only, `SameSite=Lax` cookie with 256 bits of randomness; only its SHA-256 hash is stored. |
| Guest API (Phase 3) | `/api/public/*` accepts only JSON with a matching `Origin` (CSRF), is rate limited per IP, per table and per guest, and never trusts client prices: `place_order` recomputes prices, tax and options. Orders are idempotent per session key. Optional table PIN and waiter approval stop people outside the restaurant from ordering with a photographed QR code. Guest RPCs are executable only by the service role. |
| 3D uploads (Phase 4) | Uploaded straight to the `food-3d` bucket under the restaurant prefix (storage RLS: `menu.manage`). The server re-reads each file header before recording it and deletes files that are not real GLB/USDZ. Showing models to guests needs `menu.publish`; test models can never be shown. |
| Rate limiting (Phase 2) | `rate_limit_hit()` for guest endpoints, callable only with the service key. |
| Payments (Phase 5 & 7) | Webhooks verified by provider signature (`timingSafeEqual` HMAC-SHA256) before DB writes, stored once (`payment_webhook_events` uniqueness), payments idempotent per provider id. A pending online intent from the last 30 minutes blocks another that would exceed the balance (`pending_payment_exists`); older abandoned intents don't, and a late capture is flagged for refund; verified webhooks for voided invoices or overpayments record the payment for refund without marking void invoices paid or pushing `paid_minor > total_minor`. |
| HTTP Headers (Phase 7) | `next.config.ts` sets `Content-Security-Policy` (allowing `self`, Supabase `https`/`wss`, Razorpay/Stripe checkouts, and Google `gstatic` Draco/KTX2 decoders for `model-viewer`), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, and `Referrer-Policy: strict-origin-when-cross-origin`. |

## Service key usage

`SUPABASE_SECRET_KEY` bypasses RLS. It is used only by `src/lib/supabase/admin.ts`, and only after the calling code has authorized the request itself:

- Sending staff invitation emails (after RLS has accepted the invited membership insert).
- Guest QR menu (`src/features/guest/menu-data.ts`), after validating the token, table, branch and restaurant status. Guest ordering endpoints (`src/app/api/public/`) pass only the hashed guest cookie to service-role RPCs, which re-check the session and guest status.
- Payment webhooks (after signature verification).

## Phase 7 security audit summary

- **RLS audit**: All 73 `public` tables have `ENABLE ROW LEVEL SECURITY`; `anon` has zero table privileges; `authenticated` and `service_role` rely on `app.is_member`, `app.has_permission`, and `app.is_platform_admin`. `platform_admins` gates `/platform` reads and writes.
- **RPC permission audit**: Every `SECURITY DEFINER` RPC uses `set search_path = ''`, explicitly checks `app.has_permission(...)` / `app.is_member(...)` / `app.is_platform_admin()`, or is revoked from `public, anon, authenticated` and granted solely to `service_role` (guest session/order RPCs, `create_online_payment_intent`, `apply_verified_webhook_payment`, `rate_limit_hit`).
- **Public endpoints**: `/api/public/*` enforces JSON content-type, same-origin check, hashed-IP + table + guest rate limits, and server-side pricing.
- **Secrets handling**: `SUPABASE_SECRET_KEY`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `STRIPE_SECRET_KEY`, and `STRIPE_WEBHOOK_SECRET` are strictly server-only (`server-only` guard on `admin.ts` and payment adapters).

## Reporting

Report vulnerabilities privately to the project owner. Do not open public issues for security problems.
