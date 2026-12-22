# Dinezoq

Multi-tenant restaurant operating system: QR ordering at the table, kitchen display, waiter and cashier workspaces, billing, inventory, reservations, loyalty and analytics — one Supabase database, one Next.js app.

> Status: Phase 1 (foundation, tenancy, auth, staff and settings) is complete. See [PROJECT_STATUS.md](PROJECT_STATUS.md) for what works today and what is next.

## Stack

- **Next.js 16.5** (App Router, Cache Components, React 19.3) — read [AGENTS.md](AGENTS.md); this version differs from older Next.js
- **TypeScript** (strict), **Tailwind CSS v4**, **shadcn/ui** (Radix)
- **Supabase**: Postgres with Row Level Security, Auth, Realtime, Storage
- **Zod 4**, **React Hook Form**, **TanStack Query**, **Motion**
- **Vitest** + **PGlite** (in-process Postgres) for database tests, **Playwright** for end-to-end tests

## Getting started

Requires Node.js 20.9 or newer.

```bash
npm install
cp .env.example .env.local   # fill in Supabase URL and keys
npm run dev
```

Without Supabase credentials the app still starts and shows a "Configuration required" screen. To get a working database see [DEPLOYMENT.md](DEPLOYMENT.md) (apply migrations, create a plan, enable sign-up).

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build and server |
| `npm run typecheck` | Generates route types (`next typegen`) and runs `tsc` |
| `npm run lint` | ESLint (Next.js + React Compiler rules) |
| `npm test` | Unit and database tests (Vitest + PGlite, no Supabase needed) |
| `npm run check` | Lint, typecheck and tests |
| `npm run db:types` | Regenerates `src/lib/supabase/database.types.ts` from the migrations |
| `npm run db:push` | Applies migrations to the linked Supabase project (Supabase CLI) |

Run `npm run db:types` after every migration change.

## Project layout

```
src/
  app/                 Routes (App Router). Pages stay thin.
  features/<module>/   Server actions + client components per module
  components/ui/       shadcn/ui primitives
  components/          Shared app components
  lib/                 Auth, Supabase clients, env, money/time helpers, validation
  proxy.ts             Session refresh + coarse sign-in gate (Next 16 "middleware")
supabase/migrations/   The whole schema, RLS policies and RPCs
tests/db/              PGlite tests for migrations, tenancy isolation and RLS
tests/unit/            Pure function tests
```

## Documentation

- [ARCHITECTURE.md](ARCHITECTURE.md) — how requests, auth, tenancy and data flow work
- [DATABASE.md](DATABASE.md) — schema overview by migration
- [SECURITY.md](SECURITY.md) — threat model and the controls in place
- [DEPLOYMENT.md](DEPLOYMENT.md) — Supabase + Vercel setup, bootstrap, email templates, backups
- [PROJECT_STATUS.md](PROJECT_STATUS.md) — implemented, pending, blockers, verification results
