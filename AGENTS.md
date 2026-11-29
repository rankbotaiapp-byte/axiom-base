# Axiom Shop — agent notes

Workspace root: **`C:\Users\eric\axiom-shop`**. Never use **`H:\axiom-shop`**.

You are building Axiom: Cyber-Obsidian tenant storefronts, Autopilot growth, Twilio booking, Stripe unlock/Connect, and the `/master` desk. Persistent rules live in `.cursor/rules/` (`axiom-core`, `axiom-storefront-closer`, `axiom-autopilot-crons`, `axiom-visual-design`).

## Directories

| Path | Role |
|---|---|
| `src/app/` | Next.js App Router (tenants `/t/[slug]`, `/master`, APIs) |
| `src/app/api/webhooks/` | Stripe, Twilio, telemetry, Vapi (extend here for Meta/GBP) |
| `src/app/api/outreach/cron/` | Live scheduler entry (`vercel.json` → `/api/outreach/cron`) |
| `src/components/storefront/` | Tenant HUD, HELP fab, conversion drawer |
| `src/components/master/` | Growth, Treasury, Autopilot approval queue |
| `src/lib/axiom/` | Domain logic (booking, billing, social, guards) |
| `migrations/` | Canonical numbered SQL (**0105+** live here) |
| `supabase/migrations/` | Supabase-synced subset (lags numbered `migrations/`) |
| `scripts/` | `verify-full-stack.ts`, `verify-sprint2.ts`, `migrate.mjs` |
| `public/` | Static + demo media (do not index large binaries) |

## Verification

After code changes: **`npx tsc --noEmit`** (or `npm run typecheck`) and fix errors before finishing.

| Script | Purpose |
|---|---|
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Node test files under `src/lib/axiom` |
| `npm run verify:full-stack` | Simulated `test_run_id` E2E against local/dev or `VERIFY_BASE_URL` |
| `npm run verify:e2e` | Sprint-2 Twilio/QUOTE/OMW verifier (`scripts/verify-sprint2.ts`) |
| Playwright | Dependency present; reports in `playwright-report/` and `test-results/` (ignored). Prefer existing verify scripts unless the user asks for a new Playwright spec. |

Verifier shops **must** set `is_simulated = true` and a unique `test_run_id`, then delete those rows in `finally`.

## Environment safety

- Never print secrets, rewrite `.env.local`, run `vercel env pull`, or commit `.env*`.
- Do not send live SMS/email to `555` numbers; honor `OUTREACH_MODE`, quiet hours `08:00–20:00` local for prospecting, and `STOP`/opt-out.
- `$1` 14-day unlock → `$150/mo` or `$1,500` lifetime on first **real** lead; Connect fee **1.5%**.
- Leave `npm run dev` running when it is already up. Do not commit unless asked.
