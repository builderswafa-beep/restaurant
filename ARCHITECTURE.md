# Architecture

## Overview

```
Browser (staff)  ──► Next.js (Vercel) ──► Supabase Postgres (RLS)
Browser (guest)  ──► Next.js route handlers ──► Supabase (service key, after token checks)
Supabase Realtime ──► browser (order status, kitchen tickets, service requests)
Payment providers ──► /api/webhooks/* (signature verified) ──► Postgres
```

One Next.js app serves four audiences:

| Audience | Area | Identity |
| --- | --- | --- |
| Public | `/`, `/login`, `/signup` | none |
| Restaurant staff | `/dashboard/[slug]/…` (later `/kitchen`, `/waiter`, `/pos`) | Supabase Auth user + `staff_memberships` |
| Platform operators | `/platform` (planned) | Supabase Auth user + `platform_admins` |
| Diners | `/menu/[restaurantSlug]/[tableToken]` | Opaque QR token (browse); hashed guest device cookie added with ordering in Phase 3 — **not** a Supabase user |

## Multi-tenancy

- Every tenant-owned row carries `restaurant_id`; branch-scoped rows also carry `branch_id`. Composite foreign keys (`(branch_id, restaurant_id) → branches(id, restaurant_id)`) make it impossible to point a row at another tenant's branch.
- **Row Level Security is the authority.** Every table has RLS enabled; the `anon` role has no access to anything. Policies call `app.has_permission(restaurant_id, permission, branch_id)` and `app.is_member(...)`, both `SECURITY DEFINER` to avoid recursive policy evaluation.
- Staff can be restaurant-wide (`branch_id is null`) or limited to one branch. Branch-limited staff only see and change that branch's rows.
- Suspended or cancelled restaurants fail `is_member`/`has_permission`, so their staff lose access immediately.

## Authorization layers

1. `src/proxy.ts` refreshes the Supabase session cookie and redirects signed-out users away from protected prefixes. It does **not** make permission decisions.
2. Server components call `getStaffContext(slug)` / `requirePermission(slug, permission)` (`src/lib/auth/session.ts`). Missing access returns 404 to avoid confirming that a restaurant exists.
3. Server actions re-check permissions before writing (UI hiding is never the only protection) and check that RLS actually affected a row.
4. Postgres RLS + triggers enforce the same rules again, including privilege-escalation guards (`app.guard_membership_change`, `app.guard_restaurant_update`, `app.guard_role_changes`) and plan limits (`app.enforce_plan_limit`).

The permission catalogue lives in migration 0002 and is mirrored in `src/lib/auth/permissions.ts`; a unit test keeps them in sync.

## Rendering model (Next.js 16.5)

- `cacheComponents: true` and `partialPrefetching: true`. Any read of `cookies()`, `params`, `searchParams` or the database must sit under a `<Suspense>` boundary or a `loading.tsx`. Each dynamic segment has a `loading.tsx` with a skeleton.
- Configuration is checked at request time (`isConfiguredAtRuntime()` in `src/components/config-gate.tsx`) so a build without env vars does not bake the setup screen into static HTML.
- Mutations are **server actions** in `src/features/<module>/actions.ts`. They validate with Zod, write through the per-request Supabase client (RLS enforced), return an `ActionResult`, and call `refresh()` from `next/cache` to re-render the current route.
- Client components use React Hook Form with the same Zod schema as the server (`src/lib/validation/*`).

## Supabase clients

| Client | File | Use |
| --- | --- | --- |
| Server (user) | `lib/supabase/server.ts` | Default for all server code. Acts as the signed-in user; RLS applies. |
| Browser | `lib/supabase/client.ts` | Realtime subscriptions and uploads from staff UIs. |
| Admin (service) | `lib/supabase/admin.ts` | Bypasses RLS. Only after the caller has done its own authorization: staff invitation emails, guest QR endpoints, verified webhooks. `server-only` guarantees it never reaches a client bundle. |

## Money, time and numbering

- Money is stored as integer minor units (`*_minor`, bigint). Percentages are basis points. See `src/lib/money.ts`.
- Business dates are computed in the branch's (or restaurant's) time zone. See `src/lib/time.ts`.
- Order and invoice numbers come from per-branch counter tables updated inside the order/invoice transaction, so numbering has no gaps from races.

## Guest (QR) flow

1. A table QR encodes `/menu/<restaurantSlug>/<opaqueToken>`. Tokens are 192-bit random values (`randomBytes(24)`, base64url). They are stored as plain locators in `table_qr_tokens` (readable only by staff with `tables.manage`, and by the service role), and can be regenerated per table, which revokes the old one. The guest page validates the token with the admin client, checks the table is enabled, the branch active and the restaurant on trial/active, rate-limits by hashed IP (`rate_limit_hit`, 120/min), and returns only published menu data.
2. A route handler validates the token, opens or joins the table session, and sets an HTTP-only guest-device cookie (hash stored in `table_session_guests`).
3. Guests never query the database directly. Route handlers use the admin client after validating the token + cookie, and `place_order` (a `SECURITY DEFINER` RPC) recomputes every price, tax and modifier on the server with an idempotency key.
4. Order updates reach the guest through a Realtime broadcast channel named after the session's unguessable `realtime_channel`. The page also polls (15 s with active orders, 60 s otherwise) and refetches on reconnect, so a missed broadcast is reconciled.

Route handlers live in `src/app/api/public/` (`session`, `orders`, `requests`); helpers in `src/features/guest/guest-api.ts`.

## 3D food models

Models live in the public `food-3d` bucket (`<restaurant>/items/<item>/<uuid>.glb|.usdz`, poster `.webp`) and are described by `food_3d_assets`. Staff manage them at `/food-3d` (`src/features/food-3d/`). Guests get a model only through `loadBranchMenu`, which selects published, enabled, ready, non-test assets. `ModelViewer` (`src/features/food-3d/components/model-viewer.tsx`) wraps `@google/model-viewer` and imports it on demand, so the guest menu does not load three.js until a model is opened.

## Staff live screens

`/orders`, `/kitchen` and `/waiters` are server components that load data through the RLS client; their client parts call `useLiveRefresh` (`src/features/orders/use-live-refresh.ts`), which subscribes to `postgres_changes` filtered by `branch_id` (RLS still applies), debounces `router.refresh()`, refreshes after reconnect and on tab focus, and polls as a fallback. Mutations go through server actions in `src/features/orders/actions.ts`, which call the permission-checked RPCs.
