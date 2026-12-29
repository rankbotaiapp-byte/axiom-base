/** SSR parent banner above `/landing-v2.html` — aligned with outreach copy. */

export const LANDING_CRITICAL_TRADES = [
  "plumbing",
  "electrical",
  "hvac",
  "auto_repair",
  "barber",
  "tattoo",
  "fishing_guide",
  "hunting_guide",
  "beauty_salon",
] as const;

export type LandingCriticalTrade = (typeof LANDING_CRITICAL_TRADES)[number];

const TRADE_ALIASES: Record<string, LandingCriticalTrade> = {
  plumbing: "plumbing",
  plumber: "plumbing",
  "plumbing-night": "plumbing",
  electrical: "electrical",
  electrician: "electrical",
  electric: "electrical",
  hvac: "hvac",
  heating: "hvac",
  ac: "hvac",
  auto_repair: "auto_repair",
  "auto-repair": "auto_repair",
  auto: "auto_repair",
  mechanic: "auto_repair",
  barber: "barber",
  barbershop: "barber",
  "barber-shop": "barber",
  tattoo: "tattoo",
  "tattoo-shop": "tattoo",
  fishing_guide: "fishing_guide",
  "fishing-guide": "fishing_guide",
  fishing: "fishing_guide",
  "guided-fishing": "fishing_guide",
  guide: "fishing_guide",
  hunting_guide: "hunting_guide",
  "hunting-guide": "hunting_guide",
  hunting: "hunting_guide",
  outfitter: "hunting_guide",
  "guided-hunting": "hunting_guide",
  beauty_salon: "beauty_salon",
  "beauty-salon": "beauty_salon",
  salon: "beauty_salon",
  beauty: "beauty_salon",
};

export const AXIOM_TRIAL_OFFER_HOOK = "$1 for 14 days—or until Axiom books your first job.";

export const LANDING_PROOF_HEADLINE = "A 24/7 booking website that runs on its own.";

export const LANDING_PROOF_SUBHEAD =
  "Runs in the background: daily social and business ad posts, restyle your site with a text or upload to your synced number, handles scheduling, and texts you the second a job is confirmed.";

export const LANDING_PROOF_CTA = "Try it for $1";

export const LANDING_PROOF_MICRO = `${AXIOM_TRIAL_OFFER_HOOK} Then $150/mo or $1,500 lifetime.`;

export const LANDING_PROOF_PILLARS = [
  {
    title: "Self-running 24/7 booking",
    body: "Customers book while you are on a job—no phone tag.",
  },
  {
    title: "Daily social & business ads",
    body: "Posts and updates go out every day as live ads on your accounts.",
  },
  {
    title: "Restyle + instant job alerts",
    body: "Change the look with a text or upload to your synced number. Confirmed jobs text you instantly.",
  },
] as const;

/** Anonymous / no-business headline for each trade. */
export const LANDING_CRITICAL_ANONYMOUS_HEADLINE: Record<LandingCriticalTrade, string> =
  Object.fromEntries(LANDING_CRITICAL_TRADES.map((trade) => [trade, LANDING_PROOF_HEADLINE])) as Record<
    LandingCriticalTrade,
    string
  >;

/** Personalized tail after `Business · City —`. */
export const LANDING_CRITICAL_LEAD_SUFFIX: Record<LandingCriticalTrade, string> =
  LANDING_CRITICAL_ANONYMOUS_HEADLINE;

export function normalizeLandingCriticalTrade(trade: string | undefined | null): LandingCriticalTrade {
  const key = String(trade ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "_");
  if (!key) return "plumbing";
  return TRADE_ALIASES[key] ?? "plumbing";
}

export function resolveLandingCriticalHeadline(args: {
  trade?: string | null;
  businessName?: string;
  city?: string;
}): string {
  const trade = normalizeLandingCriticalTrade(args.trade);
  const anonymous = LANDING_CRITICAL_ANONYMOUS_HEADLINE[trade];
  const business = (args.businessName ?? "").trim();
  const city = (args.city ?? "").trim();
  if (!business) return anonymous;
  const place = city ? `${business} · ${city}` : business;
  return `${place} — ${LANDING_CRITICAL_LEAD_SUFFIX[trade]}`;
}

export function resolveLandingCriticalCtaLabel(_businessName?: string): string {
  return LANDING_PROOF_CTA;
}