# Axiom Shop

Cyber-obsidian tenant storefronts, Twilio booking/SMS, Stripe unlock + Connect (1.5% app fee), Resend email, and the `/master` growth desk. **Next.js 15 App Router**, strict TypeScript, Tailwind v4, Postgres via `pg` (Supabase).

## Local setup

1. **Install:** `npm install`
2. **Env:** Copy `env.example` → `.env.local` (never commit `.env*`). See [Required env](#required-env) below; `env.example` has the full list.
3. **Schema:** `npm run db:migrate` — applies numbered SQL in `migrations/` to `DATABASE_URL` (also runs on `npm run build` when a DB URL is set).
4. **Dev:** `npm run dev` → [http://localhost:3000](http://localhost:3000)
5. **Types:** `npm run typecheck` before shipping changes.

Use the **Supabase session pooler** (`pooler.supabase.com:5432`, IPv4). Direct `db.*.supabase.co` often fails Vercel builds with `ENETUNREACH`.

## Layout

| Path | Role |
|------|------|
| `src/app/` | Routes: tenants `/t/[slug]`, `/master`, APIs |
| `src/app/api/webhooks/` | Stripe, Twilio, telemetry, Vapi |
| `src/app/api/outreach/cron/` | Live outreach scheduler (Vercel cron) |
| `src/components/storefront/` | Tenant HUD, HELP fab, conversion drawer |
| `src/components/master/` | Growth, Treasury, Autopilot queue |
| `src/lib/axiom/` | Booking, billing, outreach, guards |
| `migrations/` | Canonical SQL (**0105+**); `supabase/migrations/` is a lagging sync |
| `scripts/` | Migrator + verifiers |

## Required env

Set in `.env.local` (server secrets stay out of `NEXT_PUBLIC_*` unless noted).

| Group | Variables |
|-------|-----------|
| **Database** | `DATABASE_URL` — Postgres (pooler URL on Vercel). Optional: `DIRECT_URL`. |
| **Twilio** | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`; optional `TWILIO_WEBHOOK_BASE_URL` for signed webhook tests locally. Pool: `AXIOM_TWILIO_NUMBER_POOL`. Default: `OUTREACH_MODE=simulation`, `TWILIO_A2P_LIVE=false`. |
| **Stripe** | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PUBLISHABLE_KEY` (or `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`); recurring unlock → pro: `STRIPE_PRICE_AXIOM_PRO`. Test/live key pairs must match mode (`sk_test_` + `pk_test_`). |
| **Resend** | `RESEND_API_KEY`, `RESEND_FROM`; optional `RESEND_REPLY_TO`. |
| **Cron** | `CRON_SECRET` or `OUTREACH_CRON_SECRET` — required for `POST /api/outreach/cron` and other scheduled routes (401 if missing/wrong). Vercel can set `CRON_SECRET` for platform crons in `vercel.json`. |

Also typical for a full desk: `BETTER_AUTH_URL`, `BETTER_AUTH_SECRET`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `MASTER_ADMIN_BYPASS_KEY`. Names-only audit: `node scripts/env-audit.mjs`.

**Outreach safety:** Keep `OUTREACH_MODE=simulation` until launch. Do not send live SMS/email to **555** numbers. Honor quiet hours and `STOP`/opt-out. Verifier runs must use `is_simulated = true` and a unique `test_run_id`, then delete those rows.

**Billing:** $1 / 14-day unlock → $150/mo or $1,500 lifetime on the **first verified real lead** (`is_simulated = false`). Simulated/`test_run_id` rows must not trigger billing or live ROI.

## Verification

| Command | What it does |
|---------|----------------|
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Node unit tests under `src/lib/axiom` (and related `src/lib`) |
| `npm run verify:e2e` | Sprint-2 Twilio / QUOTE / OMW HTTP verifier (`scripts/verify-sprint2.ts`) |
| `npm run verify:full-stack` | Simulated `test_run_id` E2E vs local or `VERIFY_BASE_URL` |
| `npm run verify:e2e-full` | Playwright + HTTP E2E; spawns Next on `VERIFY_PORT` (default **3005**) unless `E2E_SKIP_SERVER_START=1` |

Example against an already-running dev server:

```bash
VERIFY_BASE_URL=http://127.0.0.1:3000 npm run verify:full-stack
```

## Agent / contributor notes

Operator and safety defaults for automation live in [`AGENTS.md`](AGENTS.md) and `.cursor/rules/`.