# DineOS: Premium UI/UX Redesign Prompt (visual only)

Copy everything below the line into Antigravity.

---

You are redesigning the **look and feel** of DineOS, a restaurant SaaS (QR table ordering, staff dashboard, kitchen display, POS billing, inventory, reports). The goal: make it feel **unique, premium and alive**, like a high-end product (think Linear, Stripe Dashboard, Vercel, Apple), with glass surfaces, rich hover effects, smooth motion and animated revenue charts.

## 0. HARD RULES (read first, never break)

This is a **visual-only** redesign. The app is live with real restaurants and real money.

1. **Do not change any behaviour.** Do not edit, rename, move or delete:
   - anything in `src/features/**/actions.ts`, `*-actions.ts`, `data.ts`, `*-data.ts`, `menu-data.ts`, `guest-api.ts`, `cart.ts`, `cart-store.ts`
   - `src/lib/**` (Supabase clients, money, env, validation), `src/app/api/**`, `src/proxy.ts` / middleware, `next.config.ts` (CSP), `supabase/**`, `tests/**`
   - props, state, event handlers, form fields, `name=` attributes, server action calls, routes, links, `href`s, query keys, Realtime subscriptions
2. Only change **JSX structure for styling, `className`s, CSS, and purely visual components** (wrappers, decorative elements, animations).
3. **No fake data.** Every number, chart and list must keep using the real data it uses today. Do not add placeholder stats, dummy charts, "Lorem", or buttons that do nothing. If a premium layout wants a stat we don't have, leave it out.
4. **No new heavy dependencies.** Use what's installed: Tailwind CSS v4, shadcn/radix (`src/components/ui`), `motion` (`motion/react`), `lucide-react`, `next-themes`. Build charts with SVG + `motion`, **not** Recharts/Chart.js/D3.
5. Keep **light and dark mode** both working. Keep the restaurant's brand color (`--brand`, set per restaurant) as the accent on guest pages.
6. Keep **accessibility**: visible focus rings, contrast ≥ 4.5:1 for text (also on glass), all hover effects also on `:focus-visible`, and respect `prefers-reduced-motion` (the app already wraps everything in `<MotionConfig reducedMotion="user">`).
7. Keep it **fast on cheap Android phones**: no blur on large scrolling lists, animate only `transform`/`opacity`, no layout thrash, no autoplaying canvas backgrounds.
8. After every section: run `npm run lint`, `npx tsc --noEmit`, `npm test`, `npm run build` (with `NODE_OPTIONS=--max-old-space-size=6144`). All must pass. Fix only styling-related errors; if a test fails, you changed behaviour, so revert that change.
9. Work in small commits per area (e.g. "UI: dashboard shell glass sidebar"). Don't push; the owner pushes.

## 1. Tech context

- Next.js 16 (App Router, React 19, server components + server actions), TypeScript, Tailwind v4 with tokens in `src/app/globals.css` (`@theme inline`, oklch colors, `--radius`), fonts Inter (body) + Poppins (`font-display`) in `src/app/layout.tsx`.
- UI kit: `src/components/ui/*` (button, card, badge, dialog, sheet, tabs, table, tooltip, skeleton, sonner…). **Restyle these first**; most screens inherit from them.
- Dashboard: `src/app/dashboard/[slug]/**` + `src/features/dashboard/components/dashboard-shell.tsx` (sidebar, top bar, notification bell).
- Charts today: hand-made SVG in `src/features/ops/components/analytics-view.tsx` (and report pages under `reports/`, `analytics/`).
- Guest QR menu (phone-first): `src/app/menu/[restaurantSlug]/[tableToken]/page.tsx`, `src/features/guest/components/*` (menu list, dish popup sheet with pinned Add bar, cart, order celebration, offer strip).
- Kitchen display, POS, orders, tables, waiters, inventory, etc. live in `src/features/<area>/components`.

## 2. Design direction: "Warm Luxe Glass"

A premium hospitality feel: warm, calm, expensive. Not neon, not generic purple SaaS.

- **Palette:** keep the existing warm ivory/charcoal base. Add a deep "espresso" dark mode (`oklch(0.16 0.01 50)` background) and a refined accent gradient (amber → copper, e.g. `oklch(0.78 0.14 70)` → `oklch(0.62 0.16 40)`). Success emerald, warning amber, danger rose; all as tokens in `globals.css`, never hard-coded hex in components.
- **Typography:** Poppins for headings with tight tracking (`-0.02em`), Inter for UI, `tabular-nums` for all money/counts. Bigger, bolder KPI numbers (32–40px).
- **Depth:** 3 elevation levels as tokens (`--shadow-1/2/3`), soft and warm-tinted (not grey). Subtle 1px inner highlight on cards (`inset 0 1px 0 rgb(255 255 255 / .06)` in dark).
- **Radius:** a bit softer: `--radius: 0.875rem`; pills for badges/chips.
- **Background:** dashboard gets a very subtle radial gradient "aurora" (2 large blurred brand-tinted blobs, fixed, `pointer-events-none`, opacity ≤ .25) + optional faint noise texture (tiny inline SVG data-URI). Static, not animated.

### Glass effect (use with restraint)
Create utilities in `globals.css`:
```css
@utility glass {
  background: color-mix(in oklch, var(--card) 70%, transparent);
  backdrop-filter: blur(16px) saturate(160%);
  -webkit-backdrop-filter: blur(16px) saturate(160%);
  border: 1px solid color-mix(in oklch, var(--foreground) 8%, transparent);
}
@utility glass-strong { /* 85% opacity, blur 24px: for sticky bars, dialogs */ }
```
Use glass for: sidebar, top bar, sticky headers, dialogs/sheets, popovers, KPI cards, guest cart bar, guest dish-popup Add bar, offer strip. **Not** for every list row or table cell. Provide a `@supports not (backdrop-filter: blur(1px))` fallback with solid `--card`.

## 3. Hover & micro-interactions (global system)

Make one consistent set and reuse it:

- **Cards (`.card-hover`):** lift `translateY(-2px)`, shadow level 1→2, border brightens, and a **spotlight glow that follows the cursor** (CSS radial-gradient using `--mx/--my` custom props set by a tiny `onPointerMove` wrapper component `<SpotlightCard>`; purely visual, no logic). 200ms ease-out.
- **Buttons:** primary = accent gradient with a soft glow on hover, slight `scale(0.98)` on press, a sheen sweep (pseudo-element) on hover. Secondary/outline = glass fill on hover. Icon buttons = round, background fade-in.
- **Sidebar nav items:** animated active pill using `motion` `layoutId="nav-pill"` that slides between items; icon nudges 2px on hover; tooltip when collapsed.
- **Table rows:** background tint + left accent bar slides in on hover; row actions fade in.
- **Inputs:** focus ring as soft accent glow, label/placeholder transitions.
- **Badges/status chips:** colored dot with a gentle pulse for live states (e.g. "preparing", "new order").
- **Numbers:** KPI values **count up** on first view (motion `useSpring`/`animate` on the displayed value only; the real value is unchanged).
- **Page transitions:** content fades/slides up 8px with a 30ms stagger for cards (`motion` variants). Skeletons get a shimmer.
- **Toasts (sonner):** glass style, accent left edge, icons per type.
- Everything degrades to no motion with reduced-motion on.

## 4. Animated revenue & analytics charts

Rebuild the visuals in `analytics-view.tsx` and report pages as reusable SVG components in `src/components/charts/` (**same data in, same numbers out**):

- `<AreaChart>`: smooth curve (monotone cubic path), gradient fill fading to transparent, line **draws in** on mount (`pathLength` 0→1, 1.2s), area fades in after. Hover: vertical crosshair, dot on the point, glass tooltip with date + formatted money (use the existing `formatMoney` from `src/lib/money.ts`), and previous-period comparison if that data already exists.
- `<BarChart>`: bars grow from the baseline with stagger; hovered bar brightens, others dim to 50%.
- `<DonutChart>` (payment methods / categories): segments sweep in; hover pops the segment out 4px and shows the value in the center.
- `<Sparkline>` inside KPI cards (only where a real series exists).
- KPI card: label, big count-up number, delta chip (▲ green / ▼ red) **only if the data already has a comparison**, sparkline, glass + spotlight hover.
- Responsive (use `viewBox` + `ResizeObserver`), keyboard accessible (arrow keys move the tooltip), `role="img"` + `aria-label` summary, and a visually hidden data table for screen readers.

## 5. Screen-by-screen

1. **Dashboard shell:** glass collapsible sidebar with restaurant logo/name at top, sliding active pill, grouped sections with small caps labels; glass top bar with branch switcher, search (if it exists), notification bell with badge bounce on new alert, user menu with avatar ring. Main area on the aurora background.
2. **Overview page:** hero greeting ("Good evening, {name}") + today's date, 4 KPI cards row, revenue area chart (large), then orders by status, top dishes (with thumbnails), live tables grid. Only sections backed by existing data.
3. **Orders / Kitchen (KDS):** high-contrast, big readable tickets; status columns with colored top edge; new ticket slides in with a soft glow pulse; timer chip turns amber → red as it ages (use the existing timestamps). No glass blur here (performance + readability).
4. **POS / Billing:** clean two-pane; item tiles with image, hover lift; bill panel glass with sticky total; payment buttons large with gradient; the Discount/Coupon dialog in glass.
5. **Tables & Waiters:** floor grid of table cards with status color ring and subtle breathing animation for "needs attention"; hover shows guests/time.
6. **Menu manager / Inventory / Staff / Customers / Coupons / Reports:** premium data tables (sticky glass header, zebra-free, roomy rows, hover accent bar), empty states with a tasteful lucide icon + one-line hint + the existing primary action.
7. **Auth pages + landing (`/`, `/login`, `/signup`):** split layout, left side brand story with animated gradient mesh (CSS only, slow, reduced-motion safe), right side glass form card.
8. **Guest QR menu (phone first, 360–430px):**
   - Header card: restaurant name in large display type over a soft brand-tinted gradient; table + branch chips in glass.
   - Category nav: sticky glass chip bar; active chip has sliding `layoutId` pill; auto-scrolls into view.
   - Dish cards: image with rounded corners and slight zoom on hover/press, veg/non-veg mark, price with strike-through compare price, badges (Popular, Chef's pick) as small glass pills, "3D" chip with subtle shimmer.
   - Dish popup sheet: image hero with gradient fade into content, glass pinned Add bar (keep it pinned exactly as now), quantity stepper with springy number change.
   - Cart button: glass floating bar with item count bubble (keep the existing bounce).
   - Offer strip, order celebration, toasts: restyle only; keep behaviour.
   - Thumb-friendly: all tap targets ≥ 44px, safe-area insets kept.

## 6. Deliverables & process

1. First, show me a short **design plan** (tokens, components to restyle, screenshots of 2–3 key screens as mockups) before touching many files.
2. Then implement in this order: tokens + utilities → `src/components/ui/*` → dashboard shell → charts → overview → guest menu → remaining pages.
3. After each step: run the checks in rule 8, open the page in the browser (desktop 1440px, tablet 768px, phone 375px, light + dark) and fix overlaps, overflow and contrast.
4. At the end, give me a list of every file changed and confirm: no changes to actions/data/api/lib/supabase/tests, all checks pass, and no fake data was added.
