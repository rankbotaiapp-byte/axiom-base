/**
 * Weekly seasonal / weather demand radar — pure staging rules.
 * NOAA I/O lives in demand-radar.server.ts.
 */

import { createHash, randomBytes } from "node:crypto";
import { nationalDigits } from "./axiom-business-number.ts";
import { seasonalTrades } from "./growth-engine.ts";
import { buildTenantSocialProofCaption, formatCaptionPhone } from "./conversion-copy.ts";

export const DEMAND_NICHES = ["plumbing", "electrical", "hvac", "barber", "auto"] as const;
export type DemandNiche = (typeof DEMAND_NICHES)[number];

export const WEEKLY_POST_MIN = 5;
export const WEEKLY_POST_MAX = 7;
export const NOAA_ALERTS_URL = "https://api.weather.gov/alerts/active";

export type DemandSignalType = "weather" | "seasonal" | "holiday" | "manual";

export type DemandSignal = {
  id: string;
  zipCode: string;
  niche: DemandNiche;
  signalType: DemandSignalType;
  headline: string;
  summary: string;
  urgencyScore: number;
  expiresAt: string | null;
  seasonalTheme: string;
};

export type ApprovalPost = {
  id: string;
  caption: string;
  seasonalTheme: string;
  scheduledFor: string | null;
  sourceVideoHash: string;
  status: string;
  /** Daily-brief drafts only (migration 0124). */
  funnel?: string;
  ctaLabel?: string;
  ctaUrl?: string;
  imageUrl?: string;
};

export type ApprovalPack = {
  slug: string;
  shopName: string;
  token: string;
  posts: ApprovalPost[];
};

export type StagedWeeklyPost = {
  /** Structured funnel tag (same vocabulary as the daily brief). */
  funnel: "emergency" | "seasonal_holiday" | "proof_quote" | "counter_competitor";
  caption: string;
  seasonalTheme: string;
  scheduledFor: string;
  sourceVideoHash: string;
  demandSignalId: string;
  clipHint: "klap" | "opusclip" | "studio";
  channels: Array<"facebook" | "instagram" | "gbp">;
};

export function isDemandNiche(value: string): value is DemandNiche {
  return (DEMAND_NICHES as readonly string[]).includes(value);
}

export function normalizeDemandNiche(raw: string | null | undefined): DemandNiche {
  const key = String(raw || "").toLowerCase();
  if (key.includes("electric")) return "electrical";
  if (key.includes("hvac") || key.includes("heat") || key.includes("cool")) return "hvac";
  if (key.includes("barber") || key.includes("salon")) return "barber";
  if (key.includes("auto") || key.includes("mechanic")) return "auto";
  if (isDemandNiche(key)) return key;
  return "plumbing";
}

export function zipFromAddress(address: string): string {
  const match = address.match(/\b(\d{5})(?:-\d{4})?\b/);
  return match?.[1] || "";
}

/** NANP 555 in the NXX (central office) is reserved — never live-send. */
export function isReserved555Number(phone: string): boolean {
  const digits = nationalDigits(phone);
  if (digits.length < 10) return /555/.test(digits);
  return digits.startsWith("555") || digits.slice(3, 6) === "555";
}

export function sourceVideoHash(parts: Array<string | number>): string {
  return createHash("sha256").update(parts.map((part) => String(part)).join("|")).digest("hex").slice(0, 40);
}

export function mintApprovalToken(): string {
  return randomBytes(24).toString("base64url");
}

export type NoaaAlertFeature = {
  id?: string;
  properties?: {
    event?: string;
    headline?: string;
    description?: string;
    areaDesc?: string;
    ends?: string;
    expires?: string;
    geocode?: { ZIP?: string[] };
  };
};

export function mapNoaaFeaturesToSignals(
  features: NoaaAlertFeature[],
  zipCode: string,
  niche: DemandNiche,
  now = new Date(),
): DemandSignal[] {
  const out: DemandSignal[] = [];
  for (const feature of features.slice(0, 40)) {
    const props = feature.properties || {};
    const zips = props.geocode?.ZIP ?? [];
    if (zipCode && zips.length && !zips.includes(zipCode)) continue;
    const parsed = parseNoaaAlertEvent(props.event || props.headline || "");
    if (!parsed.niches.includes(niche)) continue;
    out.push({
      id: String(feature.id || `nws_${createHash("sha1").update(props.headline || props.event || "x").digest("hex").slice(0, 12)}`),
      zipCode: zipCode || zips[0] || "",
      niche,
      signalType: "weather",
      headline: (props.headline || props.event || "Weather desk").slice(0, 160),
      summary: (props.description || props.areaDesc || "").replace(/\s+/g, " ").trim().slice(0, 400),
      urgencyScore: parsed.urgency,
      expiresAt: props.ends || props.expires || null,
      seasonalTheme: parsed.theme,
    });
  }
  for (const hook of activeHolidayHooks(now)) {
    if (!hook.niches.includes(niche)) continue;
    out.push({
      id: `hol_${hook.id}_${now.getUTCFullYear()}`,
      zipCode,
      niche,
      signalType: "holiday",
      headline: hook.headline,
      summary: hook.summary,
      urgencyScore: 60,
      expiresAt: null,
      seasonalTheme: hook.theme,
    });
  }
  return out;
}

export function parseNoaaAlertEvent(eventName: string): { niches: DemandNiche[]; theme: string; urgency: number } {
  const event = eventName.toLowerCase();
  if (/freeze|frost|winter storm|ice|blizzard|cold/.test(event)) {
    return { niches: ["plumbing", "hvac"], theme: "freeze_watch", urgency: 90 };
  }
  if (/heat|excessive heat|red flag/.test(event)) {
    return { niches: ["hvac", "electrical"], theme: "heat_wave", urgency: 88 };
  }
  if (/flood|flash flood|rain/.test(event)) {
    return { niches: ["plumbing", "auto"], theme: "flood_watch", urgency: 85 };
  }
  if (/thunder|wind|tornado|severe/.test(event)) {
    return { niches: ["electrical", "auto"], theme: "storm_watch", urgency: 80 };
  }
  if (/fire|smoke/.test(event)) {
    return { niches: ["hvac", "auto"], theme: "air_quality", urgency: 70 };
  }
  return { niches: ["plumbing"], theme: "weather_desk", urgency: 40 };
}

export type HolidayHook = {
  id: string;
  month: number;
  day?: number;
  week?: number;
  theme: string;
  niches: DemandNiche[];
  headline: string;
  summary: string;
};

export const HOLIDAY_HOOKS: readonly HolidayHook[] = [
  {
    id: "new_year_pipes",
    month: 1,
    day: 1,
    theme: "new_year_pipes",
    niches: ["plumbing", "hvac"],
    headline: "New-year freeze check",
    summary: "Holiday travel plus cold snaps — offer a same-week pipe and heat check.",
  },
  {
    id: "super_bowl_clog",
    month: 2,
    week: 2,
    theme: "game_day_drains",
    niches: ["plumbing"],
    headline: "Game-day drain backup",
    summary: "Busy kitchens clog drains. Book overflow windows before kickoff.",
  },
  {
    id: "july_electrical",
    month: 7,
    day: 4,
    theme: "holiday_load",
    niches: ["electrical"],
    headline: "Holiday electrical load",
    summary: "Extra lights and outdoor circuits trip panels. Same-day breaker visits.",
  },
  {
    id: "back_to_school_cuts",
    month: 8,
    week: 3,
    theme: "back_to_school",
    niches: ["barber"],
    headline: "Back-to-school lineup",
    summary: "Parents book fades the last two weeks of August. Open Saturday holds.",
  },
  {
    id: "thanksgiving_travel",
    month: 11,
    week: 4,
    theme: "holiday_travel",
    niches: ["auto", "hvac"],
    headline: "Holiday-travel safety check",
    summary: "Road trips plus first-heat weekend. Offer a 30-minute van and furnace look.",
  },
  {
    id: "christmas_heat",
    month: 12,
    day: 20,
    theme: "holiday_heat",
    niches: ["hvac", "plumbing"],
    headline: "Holiday heat and pipes",
    summary: "Guests plus frozen nights. Pre-book no-heat and leak windows.",
  },
];

export function activeHolidayHooks(now: Date): HolidayHook[] {
  const month = now.getUTCMonth() + 1;
  const day = now.getUTCDate();
  const week = Math.ceil(day / 7);
  return HOLIDAY_HOOKS.filter((hook) => {
    if (hook.month !== month) return false;
    if (typeof hook.day === "number") return Math.abs(hook.day - day) <= 5;
    if (typeof hook.week === "number") return hook.week === week;
    return true;
  });
}

export function seasonalThemeFor(now: Date, state: string, niche: DemandNiche): string {
  const lead = seasonalTrades(now, state)[0] || "plumbing";
  if (niche === "barber") return "local_lineup";
  if (niche === lead) return `peak_${niche}`;
  return `evergreen_${niche}`;
}

/**
 * Staged caption: Local Pain Hook -> Proof-of-Work -> "Text CHECK to {phone}" micro-CTA.
 * Live signals (weather, seasonal spikes) drive the hook; evergreen slots use the niche pain hook.
 * Photo routing is untouched: applyAxiomBrandStamp still runs at publish time.
 */
export function captionForPost(input: {
  shopName: string;
  city: string;
  niche: DemandNiche;
  theme: string;
  headline: string;
  bookUrl: string;
  tenantPhone?: string;
  proofSummary?: string;
  liveSignal?: boolean;
}): string {
  return buildTenantSocialProofCaption({
    tenantName: input.shopName,
    city: input.city,
    niche: input.niche,
    tenantPhone: formatCaptionPhone(input.tenantPhone) || input.tenantPhone || "",
    proofSummary: input.proofSummary,
    bookUrl: input.bookUrl,
    signalHeadline: input.liveSignal ? input.headline : "",
  });
}

/** Weather → emergency, holiday/seasonal → seasonal_holiday, evergreen/manual → proof_quote. */
export function funnelForSignal(
  signal: Pick<DemandSignal, "signalType" | "urgencyScore">,
  evergreen = false,
): StagedWeeklyPost["funnel"] {
  if (evergreen) return "proof_quote";
  if (signal.signalType === "weather" && signal.urgencyScore >= 70) return "emergency";
  if (signal.signalType === "holiday" || signal.signalType === "seasonal" || signal.signalType === "weather") return "seasonal_holiday";
  return "proof_quote";
}

export function weekSchedule(now: Date, count: number): Date[] {
  const n = Math.min(WEEKLY_POST_MAX, Math.max(WEEKLY_POST_MIN, count));
  const start = new Date(now.getTime() + 24 * 3600_000);
  return Array.from({ length: n }, (_, index) => new Date(start.getTime() + index * 24 * 3600_000));
}

export function stageWeeklyPosts(input: {
  shopId: string;
  shopName: string;
  slug: string;
  city: string;
  state: string;
  niche: DemandNiche;
  zipCode: string;
  origin: string;
  now?: Date;
  signals: DemandSignal[];
  existingHashes?: string[];
  /** Tenant's public SMS line for the "Text CHECK to ..." CTA. */
  tenantPhone?: string;
  /** Recent real proof-of-work blurbs (job captions); cycled across the week. */
  proofSummaries?: string[];
}): StagedWeeklyPost[] {
  const proofs = (input.proofSummaries ?? []).map((row) => row.trim()).filter(Boolean);
  const now = input.now ?? new Date();
  const bookUrl = `${input.origin.replace(/\/$/, "")}/t/${input.slug}`;
  const seen = new Set(input.existingHashes ?? []);
  const ranked = [...input.signals].sort((a, b) => b.urgencyScore - a.urgencyScore);
  const evergreen: DemandSignal = {
    id: `sig_evergreen_${input.niche}`,
    zipCode: input.zipCode,
    niche: input.niche,
    signalType: "seasonal",
    headline: `${input.niche} crews on the book this week`,
    summary: "Evergreen proof post if weather is quiet.",
    urgencyScore: 20,
    expiresAt: null,
    seasonalTheme: seasonalThemeFor(now, input.state, input.niche),
  };
  const pool = [...ranked.filter((row) => row.niche === input.niche), evergreen, ...ranked];
  const slots = weekSchedule(now, WEEKLY_POST_MAX);
  const staged: StagedWeeklyPost[] = [];
  for (const when of slots) {
    const signal = pool[staged.length % pool.length] || evergreen;
    const theme = signal.seasonalTheme || seasonalThemeFor(now, input.state, input.niche);
    const hash = sourceVideoHash([
      input.shopId,
      input.niche,
      theme,
      signal.headline,
      when.toISOString().slice(0, 10),
    ]);
    if (seen.has(hash)) continue;
    seen.add(hash);
    staged.push({
      funnel: funnelForSignal(signal, signal.id === evergreen.id),
      caption: captionForPost({
        shopName: input.shopName,
        city: input.city,
        niche: input.niche,
        theme,
        headline: signal.headline,
        bookUrl,
        tenantPhone: input.tenantPhone,
        proofSummary: proofs.length > 0 ? proofs[staged.length % proofs.length] : "",
        liveSignal: signal.id !== evergreen.id,
      }),
      seasonalTheme: theme,
      scheduledFor: when.toISOString(),
      sourceVideoHash: hash,
      demandSignalId: signal.id,
      clipHint: staged.length % 3 === 0 ? "studio" : staged.length % 3 === 1 ? "klap" : "opusclip",
      channels: ["facebook", "instagram", "gbp"],
    });
    if (staged.length >= WEEKLY_POST_MAX) break;
  }
  return staged.slice(0, WEEKLY_POST_MAX);
}

export function ownerApprovalSms(input: { shopName: string; count: number; approveUrl: string }): string {
  const shop = input.shopName.replace(/\s+/g, " ").trim() || "your shop";
  return `${shop}: ${input.count} weekly posts are waiting. 1-tap approve (or swap/edit captions): ${input.approveUrl}`;
}
