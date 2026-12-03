# Axiom mission lock (solo / small crew contractors)

Axiom serves **one job**: get and book work for **1–5 person local trade crews**.

## In-scope surfaces

| Surface | Path |
|--------|------|
| Lead preview + unlock storefront | `/t/[slug]` |
| 24/7 intent assist + booking closer | `/t/[slug]` (Intent Assist) |
| Weekly autopilot + 1-tap approve | `/t/[slug]/approve` |
| Master Command Console | `/master` |
| Supporting unlock / billing / quotes | `/onboard`, `/[shopSlug]`, `/q/*`, `/preview/*`, `/demo/*`, `/`, `/privacy`, `/terms` |

## Redirected prototype bloat (App Router)

These legacy demo pages now **301 to `/`** (studio companion routes to `/master`):

- `/abyssal-ocean`, `/aether`, `/apex-launch-control`, `/assistant-studio`, `/axiom-studio`
- `/character-studio`, `/coastal-otter`, `/companion`, `/content-creator`
- `/private-protection`, `/rogue-river-fishing`
- `/axiom/companion` → `/`, `/axiom/studio` → `/master`

TanStack `src/routes/**` prototypes (moto-elite, drone-hub, hyper-moto, etc.) remain shimmed for build compatibility but are **not** linked from the mission surfaces above.

## Area intelligence

Weekly collage + demand radar pull live hooks from `src/server/area-intelligence.ts` (Open-Meteo, Nager.Date US holidays, `preloaded_leads` competitor rollups).