/** SSR parent banner above `/landing-v2.html` — aligned with `LEAD_TRADE_COPY` hooks. */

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

export const LANDING_PROOF_HEADLINE =
  "A website that books your jobs 24/7—and runs its own daily ads.";

export const LANDING_PROOF_SUBHEAD =
  "Comes with a simple phone dashboard. Upload a job photo and Axiom writes the post, builds the ad, and updates all your social & business pages every day using today’s weather, season, and time of day.";

export const LANDING_PROOF_CTA = "Try it for $1";

export const LANDING_PROOF_MICRO =
  "$1 for 2 weeks (or until it books you a job). $150/mo after that, or $1,500 to own it outright.";

export const LANDING_PROOF_PILLARS = [
  {
    title: "Website that books jobs 24/7",
    body: "Pulls a ready trade layout so you can test it on your business right away.",
  },
  {
    title: "Daily ads matched to today’s weather, season, and time",
    body: "Drafts posts from shop time, location, and local weather. You review and control them from the simple phone dashboard before they go live.",
  },
  {
    title: "Auto-updates all your social & business pages",
    body: "Drop a photo from the truck and use it as daily proof across your page and socials.",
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
