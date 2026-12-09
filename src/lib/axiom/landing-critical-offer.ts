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

/** Anonymous / no-business headline for each trade. */
export const LANDING_CRITICAL_ANONYMOUS_HEADLINE: Record<LandingCriticalTrade, string> = {
  plumbing: "Never miss another emergency call — Axiom books while you're on the truck",
  electrical: "Never miss another service call — Axiom books while you're on the job",
  hvac: "Never miss another urgent dispatch — Axiom books while you're on the truck",
  auto_repair: "Never miss another bay booking — Axiom books while you're on the lift",
  barber: "Fill open chairs automatically — Axiom books while you're cutting",
  tattoo: "Lock in sessions & deposits — Axiom books while you're tattooing",
  fishing_guide: "Lock in charter dates & deposits — Axiom books while you're on the water",
  hunting_guide: "Lock in hunt dates & deposits — Axiom books while you're in the field",
  beauty_salon: "Fill open chairs automatically — Axiom books while you're behind the chair",
};

/** Personalized tail after `Business · City —`. */
export const LANDING_CRITICAL_LEAD_SUFFIX: Record<LandingCriticalTrade, string> = {
  plumbing: "Never miss another emergency call — Axiom books while you're on the truck",
  electrical: "Never miss another service call — Axiom books while you're on the job",
  hvac: "Never miss another urgent dispatch — Axiom books while you're on the truck",
  auto_repair: "Never miss another bay booking — Axiom books while you're on the lift",
  barber: "Fill open chairs automatically — Axiom books while you're cutting",
  tattoo: "Lock in sessions & deposits — Axiom books while you're tattooing",
  fishing_guide: "Lock in charter dates & deposits — Axiom books while you're on the water",
  hunting_guide: "Lock in hunt dates & deposits — Axiom books while you're in the field",
  beauty_salon: "Fill open chairs automatically — Axiom books while you're behind the chair",
};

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

export function resolveLandingCriticalCtaLabel(businessName?: string): string {
  const business = (businessName ?? "").trim();
  return business ? `Start ${business} for $1` : "Start my $1 preview";
}