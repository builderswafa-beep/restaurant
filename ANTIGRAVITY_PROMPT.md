# DineOS — Master prompt for the next session (Antigravity)

Copy everything below the line into Antigravity as the first message, with this folder (`restaurant/`) open as the workspace.

---

You are continuing development of **DineOS**, a multi-tenant restaurant SaaS (QR ordering at the table, kitchen display, waiters, POS and billing, inventory, reservations, customers, loyalty, analytics). Phases 1–6 are built and tested on a live Supabase project. Your job has two parts:

- **Part A:** a premium UI/UX redesign of the whole app, including the listed UI bug fixes.
- **Part B:** the remaining product work (Phases 7 and 8).

Do Part A first.

## 0. Read before you write any code

1. `AGENTS.md`: this is **Next.js 16.5 / React 19.3**, which is newer than your training data. Read `node_modules/next/dist/docs/` before using any Next API you're unsure of.
   - Middleware is `src/proxy.ts`.
   - `params`, `searchParams` and `cookies()` are async.
   - Use the global helpers `PageProps<"/route">` and `LayoutProps`.
   - Use `refresh()` from `next/cache` after mutations.
   - `cacheComponents` is on: data reads go under Suspense or `loading.tsx`.
2. `HANDOFF.md`, `PROJECT_STATUS.md` (current state, gap list, blockers), `ARCHITECTURE.md`, `DATABASE.md`, `SECURITY.md`, `DEPLOYMENT.md`.
3. `src/app/globals.css` holds the design tokens (Tailwind v4 `@theme`, light and dark). `src/components/ui/*` holds the shadcn/ui primitives.

## 1. Rules that must not be broken

- **No fake data.** No placeholder dishes, photos, numbers, testimonials or demo charts. An empty state must say what to do next and link to where to do it.
- **No dead UI.** Every button works, every link goes somewhere real, and no navigation is broken. If something can't work yet (for example, online payments without keys), say so in the UI rather than hiding a broken button.
- **Prices are calculated on the server only.** Money is integer minor units (paise), shown with `formatMoney()` from `src/lib/money.ts`. The client may show previews, but the server and database decide every amount.
- **Security:**
  - Every mutation goes through a permission-checked RPC, or a server action plus RLS.
  - RLS is on every table, and `anon` has no table access.
  - Guests reach the database only through `src/app/api/public/*` route handlers.
  - No secrets in client code. Only `NEXT_PUBLIC_*` variables reach the browser.
  - Never commit `.env.local`.
- **Permissions:** show controls according to `ctx.can("<permission>")` (see `src/lib/auth/session.ts`). The database enforces them anyway.
- **React Compiler lint:**
  - No synchronous `setState` inside an effect body.
  - No `Date.now()` or `Math.random()` during render.
  - Use `useSyncExternalStore` for external stores.
  - For a select whose options load later, keep the user's choice in state and derive the effective value with a fallback to the first option (see `suppliers-view.tsx`).
- **Database changes:**
  1. Add a new file in `supabase/migrations/` (never edit an applied one).
  2. Add a PGlite test in `tests/db/` (helpers in `tests/db/harness.ts`: `createTestDb`, `asUser`, `asService`).
  3. Run `npm run db:types`.
  4. Record the migration in `DATABASE.md` and `PROJECT_STATUS.md`.
  5. New migrations must also be applied to the live Supabase project. Tell the owner which file to run (Supabase dashboard → SQL editor, or `supabase db push`). Don't claim it is live until it is.
- **Tests:** keep `vitest.config` `execArgv: ["--liftoff-only"]` and `fileParallelism: false`. The WASM Postgres runs out of memory otherwise.
- **Windows:** never write files with PowerShell `Set-Content -Encoding utf8`, because it adds a BOM that breaks SQL and JSON. Use the editor's own file tools.
- **Accessibility (WCAG 2.1 AA):**
  - Every input has a linked `<Label htmlFor>`.
  - Icon-only buttons have an `aria-label`.
  - Focus is visible and dialogs trap focus.
  - Colour contrast is at least 4.5:1, in both light and dark mode.
- Ask the owner only for credentials, real food photos and 3D models, or business decisions such as plan pricing. Decide everything else yourself and write the decision down.

## 2. Part A: premium UI/UX redesign

**Goal:** make DineOS look and feel like a premium, modern restaurant product, not a template. Keep every flow and its behaviour working exactly as now; this is a visual and UX refresh.

**Design direction:**
- Warm and appetising for guests, calm and dense for staff.
- Keep the existing fonts: Poppins for the guest menu, Inter for dashboards.
- Keep the terracotta primary and warm neutrals, refined into a real token scale: surfaces, borders, muted text, success, warning, danger, and the status colours for orders, tables and invoices.
- Consistent spacing, radius and shadow scales. Smooth but subtle motion: Motion is installed, and it must honour `prefers-reduced-motion`.
- Proper dark mode.
- Mobile first for the guest menu and the waiter screen. Tablet first for the kitchen display and POS (big touch targets, at least 44 px). Desktop for admin pages.
- Put shared patterns into components instead of copy-pasting class strings: page header, stat card, empty state, status badge, data table, form field, money, confirm dialog.

**Screens, in priority order:**

1. **Guest QR menu.** Files: `src/app/menu/[restaurantSlug]/[tableToken]`, `src/features/guest/components/*`.
   - Covers the hero/branding, category navigation, item cards with photos, the item configurator (sizes, add-ons), the cart, the order tracker, call waiter and request bill.
   - Fix: the item card shows the base price (₹249) even when the item has sizes. Show "from ₹149" (the lowest size price).
   - Fix: the X button in the "My orders" sheet does not close it (Escape does).
   - Reduce how often it polls `/api/public/session`. Realtime already pushes updates, so poll only as a slow fallback or after reconnecting.
2. **Dashboard shell and overview.** Files: `src/features/dashboard/components/dashboard-shell.tsx`, `src/app/dashboard/[slug]/page.tsx`. Covers the sidebar, top bar, branch switcher, theme toggle and overview stats.
3. **Kitchen display.** File: `src/features/orders/components/kitchen-display.tsx`.
   - Readable from 2 m away, with clear timers and late alerts.
   - Fix: takeaway tickets show "No table". Show "Takeaway" (same in `orders-board.tsx`).
4. **Waiter workspace.** File: `src/features/orders/components/waiter-workspace.tsx`.
   - Fix: the order composer's footer spills past the left edge of the sheet.
   - Fix: the button reads "Send 1 items". Use the correct plural.
5. **POS and billing.** Files: `src/features/billing/components/pos-workspace.tsx`, `invoice-customer-panel.tsx`, `payments-ledger.tsx`.
   - Fix: the split-bill tabs say "Bill #1" for share 2 of 2. Label them "Share 1/2", "Share 2/2", or with the invoice number once issued.
   - Keep the loyalty panel (link customer, redeem points, "earns N points") and the receipt print view.
6. **Ops pages.** Files: `src/features/ops/components/*` (reservations, customers, loyalty, coupons, inventory, suppliers, analytics, reports).
   - Fix: labels not linked to their inputs in the reservations, customers, ingredient and coupon dialogs, and in the loyalty "Award or Redeem Points" form.
   - Charts: real data only, accessible colours, a table view or `aria` description.
7. **Menu management, tables and QR, 3D library, staff and roles, settings, branches.**
8. **Auth pages, onboarding, landing page** (`src/app/page.tsx`, `src/features/auth`, `src/features/onboarding`).

**How to verify Part A:**
- `npm run check` (lint, typecheck, tests) and `npm run build` must pass.
- Then run the app (`npm run build && npm start`, or `npm run dev`) and walk through every screen in light and dark mode, at 375 px, 768 px and 1280 px wide.
- Re-run the full service loop by hand:
  1. Create an item → guest orders from the QR link → the kitchen accepts, starts and marks it ready → the waiter serves it.
  2. Generate the bill → discount or coupon → link a customer → redeem points → issue → pay → the customer earns points → close the table.
  3. A takeaway order.
- There must be no console errors and no server errors.
- Take before and after screenshots of the main screens.

## 3. Part B: remaining work

Do this only after Part A is merged and verified.

**Phase 7: platform console and security review**
- `/platform`, for platform admins only (`app.is_platform_admin()`):
  - restaurants list and status (suspend or reactivate)
  - subscriptions and plans (create and edit plans; pricing comes from the owner)
  - feature flags (for example `platform.self_signup`)
  - announcements
  - support tickets
  - an audit log viewer

  The tables already exist (migrations 0002 and 0008).
- Enforce per-plan storage quotas (`max_storage_mb`) on uploads. Today only the 50 MB bucket limit applies.
- Set a Content-Security-Policy in `next.config.ts` or `src/proxy.ts`. Allow the Supabase URL (https and wss), Razorpay and Stripe checkout, and Google's CDN decoders used by `model-viewer` for Draco/KTX2.
- Open billing decisions from `PROJECT_STATUS.md` → Known limitations:
  - a verified webhook payment for a voided invoice
  - two online payment intents for the same invoice that could both be captured

  Propose a fix, ask the owner only if it is a business decision, then implement it with a test.
- Points don't expire yet (the `expire` loyalty kind exists). Guests can't see their points on the QR menu. Implement both only if the owner wants them.
- Write up the security review in `SECURITY.md`: RLS audit, permission audit of every RPC, rate limits on public endpoints, secrets handling.

**Phase 8: end-to-end tests and launch hardening**
- Playwright (already installed) end-to-end tests:
  - sign up → create restaurant
  - the menu and QR guest ordering loop
  - kitchen, waiter and POS payment
  - takeaway
  - refund
  - loyalty earn and redeem
- Performance: bundle size, image optimisation for food photos, lazy-loading the 3D viewer, database indexes for the hot queries.
- Error monitoring and logging, backups, and a deployment checklist (update `DEPLOYMENT.md`).

## 4. Things you cannot do (owner actions)

- Rotate the Supabase secret key and database password. Both were shared in a chat.
- Set the Supabase auth email templates and URL settings (`DEPLOYMENT.md` §3). Staff invitations depend on this.
- Razorpay or Stripe keys for online payments.
- Real food photos and 3D models (GLB plus USDZ).
- Plan pricing.
- Delete the test data in the `demos` restaurant when done:
  - Test Starters / Test Paneer Tikka
  - coupon TEST5
  - table T1
  - invoices INV-2026-27-0001 to 0005
  - the test customer, supplier, purchase order, ingredient and reservation
  - one orphaned photo in the `menu-media` bucket

## 5. Definition of done (every task)

1. `npm run check` and `npm run build` pass.
2. The change was checked in the running app, with no console or server errors.
3. `PROJECT_STATUS.md` is updated: what changed, what was verified, and what is still open or blocked.
4. Database changes have a migration, a test and regenerated types, and the owner has been told which migration to apply to the live project.
