/**
 * Daily Area & Niche Context Brief — pure module (no DB, no network, no clock reads
 * unless you omit `date`). Same inputs → same brief, so tests and offline runs are
 * deterministic. The server layer (daily-brief.server.ts) adds caching, optional live
 * NOAA alerts (free, no key) and owner-entered competitor offers.
 *
 * Honesty rules baked in:
 *  - Offline weather never claims an event; it says "typical {season} conditions".
 *  - Competitor offers are only ever owner/desk-entered (`source: "manual"`); with none
 *    on file the brief says so and counter-positioning copy only describes OUR shop.
 */

import { parseNoaaAlertEvent } from "./demand-radar.ts";

/* ------------------------------------------------------------------ */
/* Keys                                                                */
/* ------------------------------------------------------------------ */

export const BRIEF_VERSION = 1;
export const BRIEF_TIME_ZONE = "America/Los_Angeles";

export type BriefKey = { region: string; niche: string; date: string };

const NICHE_ALIASES: Record<string, string> = {
  plumber: "plumbing",
  plumbers: "plumbing",
  electrician: "electrical",
  electric: "electrical",
  heating: "hvac",
  "heating-cooling": "hvac",
};

export function normalizeBriefNiche(raw: string | null | undefined): string {
  const key = (raw ?? "").toLowerCase().trim().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
  if (!key) return "plumbing";
  if (NICHE_ALIASES[key]) return NICHE_ALIASES[key];
  if (/plumb|drain|sewer|water-heater/.test(key)) return "plumbing";
  if (/electric/.test(key)) return "electrical";
  if (/hvac|furnace|heat|cool|air/.test(key)) return "hvac";
  return key.slice(0, 40);
}

/** Region = two-letter state, optionally narrowed by ZIP3 (e.g. `OR-975`). */
export function normalizeRegion(input: { state?: string | null; zip?: string | null }): string {
  const state = (input.state ?? "").trim().toUpperCase().replace(/[^A-Z]/g, "").slice(0, 2) || "US";
  const zip3 = (input.zip ?? "").replace(/\D/g, "").slice(0, 3);
  return zip3.length === 3 ? `${state}-${zip3}` : state;
}

export function stateOfRegion(region: string): string {
  return region.slice(0, 2);
}

/** YYYY-MM-DD in the platform time zone. */
export function briefDate(now: Date = new Date(), timeZone = BRIEF_TIME_ZONE): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function briefCacheKey(key: BriefKey): string {
  return `v${BRIEF_VERSION}|${key.region}|${key.niche}|${key.date}`;
}

/** Small stable hash for deterministic tie-breaks. */
export function stableHash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function parseDate(date: string): { y: number; m: number; d: number } {
  const [y, m, d] = date.split("-").map(Number);
  return { y: y || 2000, m: m || 1, d: d || 1 };
}

function utcDate(y: number, m: number, d: number): Date {
  return new Date(Date.UTC(y, m - 1, d));
}

function daysBetween(a: string, b: string): number {
  const pa = parseDate(a);
  const pb = parseDate(b);
  return Math.round((utcDate(pb.y, pb.m, pb.d).getTime() - utcDate(pa.y, pa.m, pa.d).getTime()) / 86_400_000);
}

function iso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/* ------------------------------------------------------------------ */
/* Season                                                              */
/* ------------------------------------------------------------------ */

export type Season = "winter" | "spring" | "summer" | "fall";

/** States where "winter" is mild (no hard-freeze framing by default). */
const MILD_WINTER_STATES = new Set(["FL", "HI", "AZ", "CA", "TX", "LA", "PR", "GU"]);

export function seasonFor(date: string, state: string): { season: Season; label: string; mildWinter: boolean } {
  const { m } = parseDate(date);
  const season: Season = m === 12 || m <= 2 ? "winter" : m <= 5 ? "spring" : m <= 8 ? "summer" : "fall";
  const mildWinter = MILD_WINTER_STATES.has(state.toUpperCase());
  const label =
    season === "winter"
      ? mildWinter
        ? "mild winter"
        : "winter freeze season"
      : season === "summer"
        ? "summer heat and peak usage"
        : season === "fall"
          ? "fall prep before the cold"
          : "spring thaw and storm season";
  return { season, label, mildWinter };
}

/* ------------------------------------------------------------------ */
/* Occasions                                                           */
/* ------------------------------------------------------------------ */

export type Occasion = { id: string; name: string; date: string; daysAway: number; angle: string };

function nthWeekday(y: number, m: number, weekday: number, n: number): Date {
  const first = utcDate(y, m, 1);
  const offset = (weekday - first.getUTCDay() + 7) % 7;
  return utcDate(y, m, 1 + offset + (n - 1) * 7);
}

function lastWeekday(y: number, m: number, weekday: number): Date {
  const last = new Date(Date.UTC(y, m, 0));
  const offset = (last.getUTCDay() - weekday + 7) % 7;
  return utcDate(y, m, last.getUTCDate() - offset);
}

type OccasionDef = { id: string; name: string; on: (y: number) => Date; angles: Record<string, string>; generic: string };

const OCCASIONS: OccasionDef[] = [
  {
    id: "new_year",
    name: "New Year's Day",
    on: (y) => utcDate(y, 1, 1),
    angles: { plumbing: "Holiday guests leave, frozen-pipe calls arrive", hvac: "First cold snap of the year" },
    generic: "Start the year with the job you've been putting off",
  },
  {
    id: "game_day",
    name: "Big Game Sunday",
    on: (y) => nthWeekday(y, 2, 0, 2),
    angles: { plumbing: "Game-day kitchens and bathrooms get a workout" },
    generic: "Get it fixed before the weekend crowd",
  },
  {
    id: "memorial_day",
    name: "Memorial Day",
    on: (y) => lastWeekday(y, 5, 1),
    angles: { hvac: "First heat of the season — AC check before the long weekend" },
    generic: "Long-weekend prep",
  },
  {
    id: "independence_day",
    name: "Fourth of July",
    on: (y) => utcDate(y, 7, 4),
    angles: { electrical: "Outdoor lights and extra loads trip breakers", hvac: "Peak AC load over the holiday" },
    generic: "Holiday-weekend availability",
  },
  {
    id: "labor_day",
    name: "Labor Day",
    on: (y) => nthWeekday(y, 9, 1, 1),
    angles: { hvac: "Switch-over tune-up before fall" },
    generic: "End-of-summer catch-up",
  },
  {
    id: "halloween",
    name: "Halloween",
    on: (y) => utcDate(y, 10, 31),
    angles: { electrical: "Outdoor decorations on shared circuits" },
    generic: "Fall prep before the holidays",
  },
  {
    id: "thanksgiving",
    name: "Thanksgiving",
    on: (y) => nthWeekday(y, 11, 4, 4),
    angles: {
      plumbing: "The day after Thanksgiving is the busiest drain day of the year",
      hvac: "Full house, furnace working overtime",
    },
    generic: "Get it done before guests arrive",
  },
  {
    id: "christmas",
    name: "Christmas",
    on: (y) => utcDate(y, 12, 25),
    angles: {
      plumbing: "Guests, long showers and full disposals",
      electrical: "Holiday lights on overloaded circuits",
      hvac: "No-heat calls spike with houseguests",
    },
    generic: "Holiday-week availability",
  },
];

export function upcomingOccasions(date: string, niche: string, withinDays = 14): Occasion[] {
  const { y } = parseDate(date);
  const out: Occasion[] = [];
  for (const def of OCCASIONS) {
    for (const year of [y, y + 1]) {
      const on = iso(def.on(year));
      const daysAway = daysBetween(date, on);
      if (daysAway >= 0 && daysAway <= withinDays) {
        out.push({ id: def.id, name: def.name, date: on, daysAway, angle: def.angles[niche] ?? def.generic });
      }
    }
  }
  return out.sort((a, b) => a.daysAway - b.daysAway);
}

/* ------------------------------------------------------------------ */
/* Weather                                                             */
/* ------------------------------------------------------------------ */

export type WeatherCondition = "freeze" | "heat" | "flood" | "storm" | "air_quality" | "normal";

export type WeatherAlertInput = { event: string; headline?: string; severity?: string };

export type BriefWeather = {
  source: "noaa" | "offline";
  condition: WeatherCondition;
  urgency: number;
  headline: string;
  alerts: Array<{ event: string; headline: string }>;
};

const THEME_TO_CONDITION: Record<string, WeatherCondition> = {
  freeze_watch: "freeze",
  heat_wave: "heat",
  flood_watch: "flood",
  storm_watch: "storm",
  air_quality: "air_quality",
};

/**
 * Live alerts (already filtered to the area by the caller) → one condition.
 * `alerts === null` means "no live data" → honest offline fallback with zero urgency.
 */
export function summarizeWeather(alerts: WeatherAlertInput[] | null, seasonLabel: string): BriefWeather {
  if (alerts === null) {
    return { source: "offline", condition: "normal", urgency: 0, headline: `Typical ${seasonLabel} conditions`, alerts: [] };
  }
  let best: { condition: WeatherCondition; urgency: number; event: string } | null = null;
  for (const alert of alerts) {
    const parsed = parseNoaaAlertEvent(alert.event || "");
    const condition = THEME_TO_CONDITION[parsed.theme] ?? "normal";
    if (condition === "normal") continue;
    if (!best || parsed.urgency > best.urgency) best = { condition, urgency: parsed.urgency, event: alert.event };
  }
  const list = alerts.slice(0, 3).map((a) => ({ event: a.event, headline: (a.headline || a.event).slice(0, 140) }));
  if (!best) return { source: "noaa", condition: "normal", urgency: 0, headline: "No active weather alerts", alerts: list };
  return { source: "noaa", condition: best.condition, urgency: best.urgency, headline: `Active alert: ${best.event}`, alerts: list };
}

/* ------------------------------------------------------------------ */
/* Competitors                                                         */
/* ------------------------------------------------------------------ */

export type CompetitorOfferInput = { competitor?: string; offer: string; observedOn?: string };

export type BriefCompetitors = {
  source: "manual" | "none";
  offers: Array<{ competitor: string; offer: string; observedOn: string }>;
  /** Positioning we can truthfully claim about OUR shop. */
  counterAngles: string[];
};

const COUNTER_ANGLES = [
  "Upfront price confirmed before any work starts",
  "Real person picks up, evenings and weekends",
  "Book online in under a minute — no phone tag",
  "Local crew, not a call center",
];

export function summarizeCompetitors(offers: CompetitorOfferInput[] | null | undefined): BriefCompetitors {
  const clean = (offers ?? [])
    .map((o) => ({
      competitor: (o.competitor ?? "").replace(/\s+/g, " ").trim().slice(0, 60) || "A nearby shop",
      offer: (o.offer ?? "").replace(/\s+/g, " ").trim().slice(0, 140),
      observedOn: (o.observedOn ?? "").slice(0, 10),
    }))
    .filter((o) => o.offer.length > 0)
    .slice(0, 5);
  const counter = clean.some((o) => /\$|%|off|discount|free|coupon/i.test(o.offer))
    ? ["Upfront price confirmed before any work starts — no bait pricing", ...COUNTER_ANGLES.slice(1, 3)]
    : COUNTER_ANGLES.slice(0, 3);
  return { source: clean.length ? "manual" : "none", offers: clean, counterAngles: counter };
}

/* ------------------------------------------------------------------ */
/* Funnels                                                             */
/* ------------------------------------------------------------------ */

export const BRIEF_FUNNELS = ["emergency", "seasonal_holiday", "proof_quote", "counter_competitor"] as const;
export type BriefFunnel = (typeof BRIEF_FUNNELS)[number];

export type CtaKind = "book" | "callback" | "quote";
export type BriefCta = { kind: CtaKind; label: string; url: string };

export const FUNNEL_CTA: Record<BriefFunnel, { kind: CtaKind; label: string; query: string }> = {
  emergency: { kind: "book", label: "Book an emergency visit", query: "emergency=1" },
  seasonal_holiday: { kind: "book", label: "Pick a window", query: "ctx=seasonal" },
  proof_quote: { kind: "quote", label: "Get a quote", query: "ctx=proof" },
  counter_competitor: { kind: "callback", label: "Get a call back with a price", query: "ctx=counter" },
};

/** Which sheet tile categories suit each funnel, best first. */
export const FUNNEL_TILE_CATEGORIES: Record<BriefFunnel, string[]> = {
  emergency: ["emergency", "fleet"],
  seasonal_holiday: ["seasonal", "maintenance"],
  proof_quote: ["before_after", "trust"],
  counter_competitor: ["trust", "maintenance", "before_after"],
};

export function isBriefFunnel(value: unknown): value is BriefFunnel {
  return typeof value === "string" && (BRIEF_FUNNELS as readonly string[]).includes(value);
}

/** Transparent precedence: live weather > occasion this week > competitor offers on file > proof. */
export function funnelForBrief(input: {
  weather: Pick<BriefWeather, "urgency">;
  occasions: Pick<Occasion, "daysAway">[];
  competitors: Pick<BriefCompetitors, "source">;
  season: { season: Season; mildWinter: boolean };
}): { funnel: BriefFunnel; reason: string } {
  if (input.weather.urgency >= 70) return { funnel: "emergency", reason: "active weather alert" };
  if (input.occasions.some((o) => o.daysAway <= 7)) return { funnel: "seasonal_holiday", reason: "occasion within 7 days" };
  if (input.competitors.source === "manual") return { funnel: "counter_competitor", reason: "competitor offers on file" };
  if (input.season.season === "winter" && !input.season.mildWinter) return { funnel: "seasonal_holiday", reason: "freeze season" };
  return { funnel: "proof_quote", reason: "default" };
}

export function ctaFor(funnel: BriefFunnel, origin: string, slug: string): BriefCta {
  const cta = FUNNEL_CTA[funnel];
  const base = `${origin.replace(/\/$/, "")}/t/${encodeURIComponent(slug)}`;
  return { kind: cta.kind, label: cta.label, url: `${base}?${cta.query}&src=brief` };
}

/* ------------------------------------------------------------------ */
/* The brief                                                           */
/* ------------------------------------------------------------------ */

export type DailyBrief = {
  version: number;
  key: BriefKey;
  cacheKey: string;
  season: { season: Season; label: string; mildWinter: boolean };
  occasions: Occasion[];
  weather: BriefWeather;
  competitors: BriefCompetitors;
  funnel: BriefFunnel;
  funnelReason: string;
  /** Words used to match collage tiles to today's context. */
  tileKeywords: string[];
};

const WEATHER_KEYWORDS: Record<WeatherCondition, string[]> = {
  freeze: ["water heater", "cold", "shutoff", "pipe", "crawlspace", "heat"],
  heat: ["pressure", "spigot", "outdoor", "tank"],
  flood: ["sump", "storm", "drain", "trench", "rain"],
  storm: ["sump", "storm", "rain", "night"],
  air_quality: ["filter", "maintenance"],
  normal: [],
};

const SEASON_KEYWORDS: Record<Season, string[]> = {
  winter: ["water heater", "cold", "seasonal"],
  spring: ["sump", "storm", "drain"],
  summer: ["pressure", "outdoor", "spigot"],
  fall: ["seasonal", "maintenance", "water heater"],
};

const OCCASION_KEYWORDS: Record<string, string[]> = {
  thanksgiving: ["kitchen", "drain", "sink", "disposal"],
  christmas: ["water heater", "kitchen", "drain"],
  game_day: ["kitchen", "drain", "floor drain"],
  new_year: ["water heater", "shutoff"],
};

export function buildDailyBrief(input: {
  region: string;
  niche: string;
  date: string;
  weatherAlerts: WeatherAlertInput[] | null;
  competitorOffers?: CompetitorOfferInput[] | null;
}): DailyBrief {
  const key: BriefKey = { region: input.region, niche: normalizeBriefNiche(input.niche), date: input.date };
  const season = seasonFor(key.date, stateOfRegion(key.region));
  const occasions = upcomingOccasions(key.date, key.niche);
  const weather = summarizeWeather(input.weatherAlerts, season.label);
  const competitors = summarizeCompetitors(input.competitorOffers);
  const { funnel, reason } = funnelForBrief({ weather, occasions, competitors, season });
  const tileKeywords = [
    ...WEATHER_KEYWORDS[weather.condition],
    ...occasions.flatMap((o) => OCCASION_KEYWORDS[o.id] ?? []),
    ...SEASON_KEYWORDS[season.season],
  ];
  return {
    version: BRIEF_VERSION,
    key,
    cacheKey: briefCacheKey(key),
    season,
    occasions,
    weather,
    competitors,
    funnel,
    funnelReason: reason,
    tileKeywords: [...new Set(tileKeywords)],
  };
}

/* ------------------------------------------------------------------ */
/* Draft copy                                                          */
/* ------------------------------------------------------------------ */

export type BriefDraft = {
  funnel: BriefFunnel;
  cta: BriefCta;
  caption: string;
  hook: string;
};

/** Short, honest caption. Weather is only mentioned when a live alert exists. */
export function buildBriefDraft(input: {
  brief: DailyBrief;
  shopName: string;
  city?: string;
  slug: string;
  origin: string;
  tileHeadline?: string;
}): BriefDraft {
  const { brief } = input;
  const shop = input.shopName.replace(/\s+/g, " ").trim().slice(0, 60) || "Our crew";
  const where = (input.city ?? "").trim() ? ` in ${input.city!.trim()}` : "";
  const cta = ctaFor(brief.funnel, input.origin, input.slug);
  const soon = brief.occasions[0];
  const hook =
    brief.funnel === "emergency"
      ? `${brief.weather.headline}${where}. If something breaks, ${shop} can be there today.`
      : brief.funnel === "seasonal_holiday"
        ? soon
          ? `${soon.name} is ${soon.daysAway === 0 ? "today" : soon.daysAway === 1 ? "tomorrow" : `${soon.daysAway} days out`}: ${soon.angle.charAt(0).toLowerCase()}${soon.angle.slice(1)}.`
          : `It's ${brief.season.label}${where}. A quick check now beats an emergency later.`
        : brief.funnel === "counter_competitor"
          ? `${brief.competitors.counterAngles[0]}. That's how ${shop} works${where}.`
          : `Real work from ${shop}${where}.`;
  const proof = (input.tileHeadline ?? "").trim();
  const caption = [hook, proof && proof !== hook ? proof : "", `${cta.label}: ${cta.url}`].filter(Boolean).join("\n\n");
  return { funnel: brief.funnel, cta, caption: caption.slice(0, 600), hook };
}
