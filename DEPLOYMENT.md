# Deployment

Target: **Vercel** (Next.js) + **Supabase** (Postgres, Auth, Realtime, Storage). Use separate Supabase projects for staging and production.

## 1. Supabase project

1. Create a project at supabase.com. Choose a region close to your restaurants (e.g. Mumbai `ap-south-1` for India).
2. Install the Supabase CLI and link the project:
   ```bash
   npx supabase login
   npx supabase init            # creates supabase/config.toml (not committed yet)
   npx supabase link --project-ref <project-ref>
   ```
3. Apply the migrations:
   ```bash
   npm run db:push
   ```
   Do **not** run `supabase/seed.sql` against staging or production — it contains development plans only.

## 2. Bootstrap (once per environment)

Run in the Supabase SQL editor:

```sql
-- 1. Subscription plans (prices are a business decision; amounts in minor units, e.g. paise)
insert into public.subscription_plans
  (code, name, price_minor, currency, billing_interval, trial_days, max_branches, max_tables, max_staff, max_storage_mb, features, sort_order)
values
  ('starter', 'Starter', 0, 'INR', 'month', 14, 1, 25, 15, 2048, '{"qr_ordering":true,"kds":true,"pos":true}', 1);

-- 2. Allow self-serve sign-up (omit to onboard restaurants manually)
insert into public.feature_flags (key, restaurant_id, enabled) values ('platform.self_signup', null, true);

-- 3. First platform administrator: sign up in the app first, then
insert into public.platform_admins (user_id)
select id from auth.users where email = 'you@example.com';
```

## 3. Auth settings

Platform admins must set up **two-step login** (Dashboard → Two-step login) before the platform console opens. It needs authenticator apps (TOTP) switched on under **Authentication → Multi-Factor**. Add a backup device: an admin who loses every device needs their factors deleted in the Supabase dashboard (**Authentication → Users**).

In **Authentication → URL Configuration**:

- Site URL: your production origin, e.g. `https://app.example.com`
- Redirect URLs: `https://app.example.com/auth/callback`, plus preview URLs (`https://*-yourteam.vercel.app/auth/callback`) and `http://localhost:3000/auth/callback`

In **Authentication → Emails → Templates**, point links at `/auth/callback` using the token hash so they work with server-side sessions (required for staff invitations, which are sent by the server):

| Template | Link |
| --- | --- |
| Confirm signup | `{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=email&next=/dashboard` |
| Invite user | `{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=invite&next=/account/password` |
| Reset password | `{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=recovery&next=/account/password` |

Configure a custom SMTP provider before launch; Supabase's built-in sender is heavily rate-limited.

## 4. Vercel

1. Import the repository. Framework preset: Next.js. Node 20.9+.
2. Environment variables (Production and Preview, using the matching Supabase project):

   | Variable | Value |
   | --- | --- |
   | `NEXT_PUBLIC_SUPABASE_URL` | Project URL |
   | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Publishable (or anon) key |
   | `SUPABASE_SECRET_KEY` | Secret (or service_role) key — mark as sensitive |
   | `NEXT_PUBLIC_APP_URL` | Public origin, no trailing slash |

   `NEXT_PUBLIC_*` values are inlined at build time: redeploy after changing them.
3. Deploy. Visit `/signup`, confirm your email, create the first restaurant.

## 5. Payments (Phase 5 — not active yet)

Webhook endpoints will be `/api/webhooks/razorpay` and `/api/webhooks/stripe`. Configure them in each provider's dashboard with the secrets from `.env.example`. Use test-mode keys outside production.

## 6. Operations

- **Health check**: `/api/health` returns `200 { ok: true, configured, timestamp }` for uptime probes.
- **Backups**: enable Point-in-Time Recovery on the production Supabase project (Pro plan). Daily backups are included by default; test a restore into a staging project quarterly.
- **Migrations**: never edit an applied migration; add a new file, run `npm run db:types`, `npm test`, then `npm run db:push` against staging before production.
- **Monitoring**: Supabase → Reports and Logs (Postgres, Auth, Realtime); Vercel → Logs and Observability.
- **Key rotation**: rotate the secret key in Supabase, update `SUPABASE_SECRET_KEY` in Vercel, redeploy.

## 7. Pre-launch checklist

1. Rotate any Supabase secret key or database password shared during setup.
2. Confirm `NEXT_PUBLIC_APP_URL` and Supabase Auth URL Configuration (§3) match production origins.
3. Verify `platform.self_signup` feature flag in `/platform` matches your onboarding policy.
4. Configure Razorpay/Stripe production keys and webhook secrets (§5) if online payments are enabled.
5. Run `npm run check`, `npm run build`, and `npm run test:e2e` against staging.
6. Confirm `Content-Security-Policy` in `next.config.ts` covers your Supabase project URL, payment providers, and `https://www.gstatic.com` (for `model-viewer` Draco/KTX2 decoders).

## Local development against a local Supabase

```bash
npx supabase init     # once
npx supabase start    # Docker required
npm run db:reset:local   # applies migrations + seed.sql
```

Copy the local URL and keys printed by `supabase start` into `.env.local`.
