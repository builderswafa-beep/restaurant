# DineOS — Session handoff

You are continuing development of **DineOS**, a multi-tenant restaurant QR ordering & management SaaS, in this folder. A previous Claude Code session built Phase 1 and was interrupted because the old machine ran out of memory. Pick up exactly where it stopped. The original full product brief is the "MASTER DEVELOPMENT PROMPT" (13 modules, 8 phases); follow it for scope, quality bar and strict rules (no fake data, no nonfunctional buttons, no broken nav, server-side pricing, RLS everywhere, no secrets in client code, document blockers).

## Read first
1. `AGENTS.md` — this is **Next.js 16.5** (React 19.3): `middleware` is now `src/proxy.ts` (export `proxy`), `params`/`searchParams`/`cookies()` are async, `PageProps<"/route">` / `LayoutProps` global helpers, `revalidateTag(tag, profile)`, `refresh()` from `next/cache`. Read `node_modules/next/dist/docs/` before using any Next API you're unsure of.
2. Skim `supabase/migrations/*.sql` (11 files) — the whole schema is already designed.

## Setup on this machine
- Run `npm install` (node_modules may be missing/corrupt after copy). Node 20.9+ required.
- Tests: `npm test` (Vitest). DB tests use **PGlite** (in-process WASM Postgres) with `tests/db/supabase-shim.sql` emulating Supabase (auth.uid, roles, storage, realtime.send). Vitest runs with `execArgv: ["--liftoff-only"]` and `fileParallelism: false` — keep these (the WASM compiler OOMs otherwise).
- `npm run db:types` regenerates `src/lib/supabase/database.types.ts` from the migrations via PGlite (run after every migration change).
- No Supabase project/credentials yet: app shows a "Configuration required" screen when env is missing.
- Windows/PowerShell gotcha: `Set-Content -Encoding utf8` adds a BOM that breaks SQL/JSON — use the Write/Edit tools instead.

## Done and verified before this handoff
- Scaffold: Next 16.5 + TS strict + Tailwind v4 + shadcn/ui (radix-nova, uses the official `cn` package) + Supabase SSR + Zod 4 + RHF + TanStack Query + Motion + Vitest + Playwright installed.
- **Database (supabase/migrations)**: 0001 foundation/enums · 0002 tenancy, plans, roles/permissions (35 permission keys, 9 system role templates), `app.has_permission/is_member/is_platform_admin`, plan-limit triggers, audit log (append-only) · 0003 dining areas, tables, opaque QR tokens, table sessions (one open per table), guest devices (hashed tokens), reservations (gist no-overlap) · 0004 menu (stations, tax rules w/ GST components, menus/schedules, categories, items w/ draft layer, branch overrides, variants, add-on groups, allergens, media, real 3D assets) · 0005 customers (separate consents), orders/items with price+tax+customization snapshots, idempotency keys, status history, kitchen tickets, service requests (dedupe index), feedback, notifications · 0006 invoices, payments (provider/idempotency uniqueness), refunds, webhook events, cash registers, coupons, loyalty ledger · 0007 inventory (immutable de-duplicated stock ledger → inventory_levels trigger, recipes, suppliers, POs, receipts, batches/expiry, transfers) · 0008 shifts, support, announcements, `rate_limit_hit` (service role only), `create_restaurant` RPC (self-signup gated by `platform.self_signup` flag) · 0009 RLS on every table (anon has zero access; generator `app.define_tenant_policies`; membership privilege-escalation guard; restaurant status/ownership guard) · 0010 realtime publication + customer broadcast triggers (`session:<realtime_channel>`) + storage buckets/policies (paths prefixed by restaurant id) · 0011 `accept_staff_invitations()`.
- `supabase/seed.sql` = dev-only plans + self-signup flag.
- App code: env, Supabase clients, `src/proxy.ts`, auth/session helpers (`getStaffContext`, `requirePermission`), money/time helpers, validation, design tokens (Inter dashboards / Poppins customer, warm neutrals, terracotta primary, dark mode), auth pages, `/onboarding`, `/dashboard` picker, `/dashboard/[slug]` layout + Overview.

## Remaining Phase 1 work (at handoff)
- `/dashboard/[slug]/settings`, `/branches`, `/staff` (invite by email, deactivate/reactivate, change role/branch, role permission matrix; owner role locked).
- Landing page; docs (`README.md`, `ARCHITECTURE.md`, `DATABASE.md`, `SECURITY.md`, `DEPLOYMENT.md`, `PROJECT_STATUS.md`); `.env.example`; `npm run build` passes.

## Phases 2–8 (summary of master prompt)
Phase 2 menu management + media uploads, tables/QR (token generation in Node with crypto, printable/bulk QR), customer menu at `/menu/[restaurantSlug]/[tableToken]` (guests use server route handlers + admin client after validating token/session cookie; never direct DB). Phase 3 `place_order` SECURITY DEFINER RPC (server pricing, idempotency, order counters, kitchen tickets, stock policy), KDS, waiter, realtime + reconnect reconciliation. Then 3D/AR, POS/payments (webhook-verified), inventory/reservations/loyalty/reports, platform console (`/platform`), security review, e2e tests. After each phase: lint, typecheck, tests, update PROJECT_STATUS.md. Ask the owner only for credentials (Supabase project, Razorpay/Stripe keys), real food photos/3D assets, or business decisions (plan pricing).

Progress since this handoff is tracked in `PROJECT_STATUS.md`.

## Handoff after Phase 4 (2026-12-07)

**Done and locally verified:** Phases 1–4 (foundation, menu/tables/QR, ordering + KDS + waiters + realtime, 3D food library + AR). Typecheck, lint, 81 tests (9 files) and `npm run build` pass. Nothing has run against a live Supabase project yet. Details per phase: `PROJECT_STATUS.md`.

**Next:**
1. Phase 5: POS, invoices, payments. Tables already exist in migration 0006 (`invoices`, `invoice_counters`, `payments`, `refunds`, `payment_webhook_events`, `cash_register_sessions`, coupons). Closing a table (`close_table_session`) does not bill yet, so link it to invoicing. Webhooks must verify the provider signature and be idempotent. Razorpay/Stripe keys come from the owner.
2. Phase 6: inventory, purchasing, reservations, customers, loyalty, coupons, analytics, reports.
3. Phase 7: platform console (`/platform`) and a security review (CSP, including Google CDN decoders for `model-viewer`; storage quotas).
4. Phase 8: end-to-end tests, performance, launch hardening.
5. Premium UI/UX refresh (owner request): restyle the dashboard and guest QR menu. Design tokens are in `src/app/globals.css`. Keep every flow working and the no-fake-data rule.

**Conventions to keep:**
- Next.js 16.5: read `node_modules/next/dist/docs/` and `AGENTS.md`. Data reads go under Suspense/`loading.tsx` (`cacheComponents`). Use the global `PageProps<"/route">` and `refresh()` from `next/cache`.
- React Compiler lint: no synchronous setState in an effect body and no `Date.now()` during render. Use `useSyncExternalStore` for stores.
- Money is in integer minor units and is priced on the server only. Every mutation goes through a permission-checked RPC or a server action plus RLS. The admin client is used only after the server has authorized the request itself.
- DB changes: add a migration in `supabase/migrations/`, a PGlite test in `tests/db/` (`createTestDb`, `asUser`, `asService`), then run `npm run db:types`.
- Keep vitest `execArgv: ["--liftoff-only"]` and `fileParallelism: false`. On Windows, don't write files with `Set-Content -Encoding utf8` (it adds a BOM).
- After each phase: lint, typecheck, test, build, then update `PROJECT_STATUS.md`.
