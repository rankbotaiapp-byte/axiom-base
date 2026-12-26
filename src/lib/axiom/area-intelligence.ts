/**
 * Local area status for weekly collage + demand radar — pure types and staging rules.
 * Network / DB live in area-intelligence.server.ts.
 */

import { sheetTileUrl, type SheetTileCategory } from "../../config/niche-sheets.ts";
import { travelContextForYmd } from "./collage-season-lock.ts";
import { selectSheetTile } from "./sheet-tiles.ts";
import {
  HOLIDAY_HOOKS,
  activeHolidayHooks,
  type DemandNiche,
  type DemandSignal,
  type DemandSignalType,
} from "./demand-radar.ts";

export type AreaCoords = { lat: number; lng: number };

export type AreaWeatherDay = {
  date: string;
  tempMinF: number;
  tempMaxF: number;
  precipitationIn: number;
  windGustMph: number;
};

export type AreaWeatherBrief = {
  days: AreaWeatherDay[];
  freezeRiskDays: string[];
  heatSpikeDays: string[];
  heavyPrecipDays: string[];
  highWindDays: string[];
  headline: string;
  summary: string;
};

export type AreaHolidayBrief = {
  withinDays: number;
  items: Array<{
    id: string;
    name: string;
    date: string;
    theme: string;
    tradeHook: string;
  }>;
  tradeMilestones: Array<{ id: string; headline: string; theme: string }>;
  headline: string;
  summary: string;
};

export type AreaCompetitorBrief = {
  city: string;
  county: string;
  state: string;
  niche: DemandNiche;
  count: number;
  avgReviewScore: number | null;
  withoutOnlineBooking: number;
  gaps: string[];
  headline: string;
  summary: string;
};

export type AreaStatusBrief = {
  generatedAt: string;
  city: string;
  state: string;
  county: string;
  niche: DemandNiche;
  coords: AreaCoords | null;
  weather: AreaWeatherBrief;
  holidays: AreaHolidayBrief;
  competitors: AreaCompetitorBrief;
  /** One-liners for owner approve desk + collage captions. */
  hooks: string[];
  contractorSummary: string;
};

export type CollageSheetId =
  | "plumbing"
  | "plumbing2"
  | "plumbing3"
  | "electrical"
  | "electrical2"
  | "barber"
  | "barber2"
  | "tattoo"
  | "tattoo_seasonal"
  | "hvac"
  | "hvac2"
  | "auto_repair"
  | "auto_repair2"
  | "fishing_guide"
  | "fishing_guide2"
  | "hunting_guide"
  | "hunting_guide2";

/** @deprecated Use CollageSheetId */
export type PlumbingCollageSheetId = CollageSheetId;

export type OccasionRank = 1 | 2 | 3 | 4;

export const TILE_RECENCY_EXCLUSION_DAYS = 21;

export type CollageWeekSlot = {
  collageCategory: SheetTileCategory;
  seasonalTheme: string;
  headline: string;
  summary: string;
  urgencyScore: number;
  signalType: DemandSignalType;
  /** Niche grid sheet for tile stills (outreach rotation). */
  sheetId?: CollageSheetId;
  /** Target publish day in the tenant's local timezone (`YYYY-MM-DD`). */
  postDate: string;
  occasionRank: OccasionRank;
  tileId?: string;
  stillUrl?: string;
};

export type PlanCollageWeekOptions = {
  slotCount?: number;
  now?: Date;
  /** Tile ids used by this shop inside the last {@link TILE_RECENCY_EXCLUSION_DAYS} days. */
  recentTileIds?: readonly string[];
};

const MS_DAY = 86_400_000;

const US_STATE_TIME_ZONE: Record<string, string> = {
  AK: "America/Anchorage",
  AL: "America/Chicago",
  AR: "America/Chicago",
  AZ: "America/Phoenix",
  CA: "America/Los_Angeles",
  CO: "America/Denver",
  CT: "America/New_York",
  DC: "America/New_York",
  DE: "America/New_York",
  FL: "America/New_York",
  GA: "America/New_York",
  HI: "Pacific/Honolulu",
  IA: "America/Chicago",
  ID: "America/Boise",
  IL: "America/Chicago",
  IN: "America/Indiana/Indianapolis",
  KS: "America/Chicago",
  KY: "America/New_York",
  LA: "America/Chicago",
  MA: "America/New_York",
  MD: "America/New_York",
  ME: "America/New_York",
  MI: "America/Detroit",
  MN: "America/Chicago",
  MO: "America/Chicago",
  MS: "America/Chicago",
  MT: "America/Denver",
  NC: "America/New_York",
  ND: "America/Chicago",
  NE: "America/Chicago",
  NH: "America/New_York",
  NJ: "America/New_York",
  NM: "America/Denver",
  NV: "America/Los_Angeles",
  NY: "America/New_York",
  OH: "America/New_York",
  OK: "America/Chicago",
  OR: "America/Los_Angeles",
  PA: "America/New_York",
  RI: "America/New_York",
  SC: "America/New_York",
  SD: "America/Chicago",
  TN: "America/Chicago",
  TX: "America/Chicago",
  UT: "America/Denver",
  VA: "America/New_York",
  VT: "America/New_York",
  WA: "America/Los_Angeles",
  WI: "America/Chicago",
  WV: "America/New_York",
  WY: "America/Denver",
};

export function resolveTenantTimeZone(state: string, fallback = "America/Los_Angeles"): string {
  const key = (state || "").trim().toUpperCase().slice(0, 2);
  return US_STATE_TIME_ZONE[key] || fallback;
}

/** `YYYY-MM-DD` in the tenant's IANA timezone. */
export function localDateYmd(now: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/** Consecutive local calendar days beginning the day after `now` in `timeZone`. */
export function weekScheduleLocalDates(now: Date, count: number, timeZone: string): string[] {
  const today = localDateYmd(now, timeZone);
  const [y, m, d] = today.split("-").map((part) => Number(part));
  if (!y || !m || !d) return [];
  const out: string[] = [];
  for (let i = 1; i <= count; i++) {
    const anchor = new Date(Date.UTC(y, m - 1, d + i, 16, 0, 0));
    out.push(localDateYmd(anchor, timeZone));
  }
  return out;
}

export function channelPublishIdempotencyKey(shopId: string, postDate: string, channel: string): string {
  const day = (postDate || "").trim().slice(0, 10);
  const target = channel.trim().toLowerCase();
  return `${shopId.trim()}:${day}:${target}`.slice(0, 160);
}

export function severeWeatherActive(brief: AreaStatusBrief): boolean {
  return (
    brief.weather.freezeRiskDays.length > 0 ||
    brief.weather.heavyPrecipDays.length > 0 ||
    brief.weather.highWindDays.length > 0 ||
    (brief.weather.heatSpikeDays.length > 0 && (brief.niche === "hvac" || brief.niche === "electrical"))
  );
}

export function celsiusToF(c: number): number {
  return Math.round((c * 9) / 5 + 32);
}

export function mmToInches(mm: number): number {
  return Math.round((mm / 25.4) * 100) / 100;
}

export function kmhToMph(kmh: number): number {
  return Math.round(kmh * 0.621371);
}

export function parseUsStateFromAddress(address: string, fallback = "OR"): string {
  const match = address.match(/\b([A-Z]{2})\b/);
  return match?.[1] || fallback;
}

/** Rough booking-page detector for competitor gap counts. */
export function lacksOnlineBooking(website: string | null | undefined, hasWebsite: boolean | null | undefined): boolean {
  const url = String(website ?? "").trim().toLowerCase();
  if (!url || hasWebsite === false) return true;
  return !/\b(book|schedule|appointment|reserv|calendly|acuity|jobber|housecall)\b/.test(url);
}

export function buildWeatherBrief(input: {
  days: AreaWeatherDay[];
}): AreaWeatherBrief {
  const freezeRiskDays: string[] = [];
  const heatSpikeDays: string[] = [];
  const heavyPrecipDays: string[] = [];
  const highWindDays: string[] = [];
  for (const day of input.days) {
    if (day.tempMinF <= 32) freezeRiskDays.push(day.date);
    if (day.tempMaxF >= 95) heatSpikeDays.push(day.date);
    if (day.precipitationIn >= 0.35) heavyPrecipDays.push(day.date);
    if (day.windGustMph >= 35) highWindDays.push(day.date);
  }
  const parts: string[] = [];
  if (freezeRiskDays.length) parts.push(`Freeze risk ${formatDayRange(freezeRiskDays)}`);
  if (heatSpikeDays.length) parts.push(`Heat spike ${formatDayRange(heatSpikeDays)}`);
  if (heavyPrecipDays.length) parts.push(`Heavy rain ${formatDayRange(heavyPrecipDays)}`);
  if (highWindDays.length) parts.push(`Wind gusts ${formatDayRange(highWindDays)}`);
  const headline = parts[0] || "Quiet weather window";
  const summary =
    parts.length > 0
      ? parts.join(". ") + "."
      : "No major weather triggers in the next two weeks — lean on proof-of-work and local booking.";
  return { days: input.days, freezeRiskDays, heatSpikeDays, heavyPrecipDays, highWindDays, headline, summary };
}

function formatDayRange(dates: string[]): string {
  if (!dates.length) return "";
  if (dates.length === 1) return shortDay(dates[0]!);
  return `${shortDay(dates[0]!)}–${shortDay(dates[dates.length - 1]!)}`;
}

function shortDay(iso: string): string {
  const d = new Date(`${iso}T12:00:00.000Z`);
  return d.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
}

export function buildHolidayBrief(input: {
  now: Date;
  publicHolidays: Array<{ date: string; localName: string; name: string }>;
  niche: DemandNiche;
  withinDays?: number;
}): AreaHolidayBrief {
  const within = input.withinDays ?? 10;
  const horizon = input.now.getTime() + within * MS_DAY;
  const items = input.publicHolidays
    .filter((row) => {
      const when = Date.parse(row.date);
      return Number.isFinite(when) && when >= input.now.getTime() && when <= horizon;
    })
    .map((row) => ({
      id: `us_${row.date}`,
      name: row.localName || row.name,
      date: row.date,
      theme: `holiday_${row.date.replace(/-/g, "")}`,
      tradeHook: tradeHookForHoliday(row.name, input.niche),
    }));
  const tradeMilestones = activeHolidayHooks(input.now)
    .filter((hook) => hook.niches.includes(input.niche))
    .map((hook) => ({ id: hook.id, headline: hook.headline, theme: hook.theme }));
  for (const hook of HOLIDAY_HOOKS) {
    if (!hook.niches.includes(input.niche)) continue;
    if (tradeMilestones.some((row) => row.id === hook.id)) continue;
    const month = input.now.getUTCMonth() + 1;
    if (hook.month === month) tradeMilestones.push({ id: hook.id, headline: hook.headline, theme: hook.theme });
  }
  const headline =
    items[0]?.name != null
      ? `${items[0].name} in ${within} days`
      : tradeMilestones[0]?.headline || "No holiday spike this week";
  const summary = [
    items.length ? `Upcoming: ${items.map((row) => row.name).join(", ")}.` : "",
    tradeMilestones.length ? `Trade window: ${tradeMilestones.map((row) => row.headline).join(" · ")}.` : "",
  ]
    .filter(Boolean)
    .join(" ")
    .trim();
  return { withinDays: within, items, tradeMilestones, headline, summary: summary || "Calendar is quiet — weather and proof posts carry the week." };
}

function tradeHookForHoliday(name: string, niche: DemandNiche): string {
  const key = name.toLowerCase();
  if (/thanksgiving|christmas|new year|labor|memorial|july/.test(key)) {
    if (niche === "plumbing") return "Holiday guests strain drains and hose bibs — book a pre-visit pipe check.";
    if (niche === "hvac") return "House full + cold nights — furnace and filter slots fill fast.";
    if (niche === "electrical") return "Extra lights and appliances — panel and GFCI check before the party.";
    if (niche === "auto") return "Road-trip season — battery and brake safety before the drive.";
    return "Holiday rush — hold open windows before the weekend books out.";
  }
  return "Local families book early for holiday weekends.";
}

export function buildCompetitorBrief(input: {
  city: string;
  county: string;
  state: string;
  niche: DemandNiche;
  count: number;
  avgReviewScore: number | null;
  withoutOnlineBooking: number;
}): AreaCompetitorBrief {
  const gaps: string[] = [];
  if (input.withoutOnlineBooking > 0) {
    gaps.push(
      `${input.withoutOnlineBooking} local ${input.niche} competitor${input.withoutOnlineBooking === 1 ? "" : "s"} with no instant online booking`,
    );
  }
  if (input.avgReviewScore != null && input.avgReviewScore < 4.2 && input.count >= 3) {
    gaps.push(`Area avg reviews ${input.avgReviewScore.toFixed(1)} — speed and 24/7 booking stand out`);
  }
  if (input.count < 3) gaps.push("Thin local SERP — own the booking CTA before another crew ads in");
  const headline =
    input.count > 0
      ? `${input.count} ${input.niche} crews near ${input.city || input.county || input.state}`
      : `Few listed ${input.niche} competitors in ${input.city || input.county || input.state}`;
  const summary = [headline, gaps[0], gaps[1]].filter(Boolean).join(" · ");
  return {
    city: input.city,
    county: input.county,
    state: input.state,
    niche: input.niche,
    count: input.count,
    avgReviewScore: input.avgReviewScore,
    withoutOnlineBooking: input.withoutOnlineBooking,
    gaps,
    headline,
    summary,
  };
}

export function contractorSummaryLine(brief: AreaStatusBrief): string {
  const chunks = [
    brief.weather.headline,
    brief.holidays.items[0]?.name ? `${brief.holidays.items[0].name} soon` : brief.holidays.tradeMilestones[0]?.headline,
    brief.competitors.gaps[0],
  ].filter(Boolean);
  return chunks.join(" + ") || "Local proof + booking CTA week";
}

export function collageHooksFromBrief(brief: AreaStatusBrief): string[] {
  const hooks = [
    brief.weather.headline,
    brief.weather.summary,
    brief.holidays.headline,
    brief.competitors.gaps[0] || brief.competitors.headline,
    `${brief.city}: Text CHECK on the storefront — you capture after-hours intent.`,
  ];
  return hooks.map((row) => row.replace(/\s+/g, " ").trim()).filter(Boolean);
}

/** Turn a live brief into demand-radar signals (merged with NOAA in the cron). */
export function areaBriefToDemandSignals(brief: AreaStatusBrief, zipCode: string): DemandSignal[] {
  const out: DemandSignal[] = [];
  if (brief.weather.freezeRiskDays.length) {
    out.push({
      id: `area_freeze_${brief.generatedAt.slice(0, 10)}`,
      zipCode,
      niche: brief.niche,
      signalType: "weather",
      headline: brief.weather.headline.startsWith("Freeze") ? brief.weather.headline : `Freeze risk ${formatDayRange(brief.weather.freezeRiskDays)}`,
      summary: brief.weather.summary,
      urgencyScore: 88,
      expiresAt: null,
      seasonalTheme: "freeze_watch",
    });
  } else if (brief.weather.heatSpikeDays.length && (brief.niche === "hvac" || brief.niche === "electrical")) {
    out.push({
      id: `area_heat_${brief.generatedAt.slice(0, 10)}`,
      zipCode,
      niche: brief.niche,
      signalType: "weather",
      headline: `Heat spike ${formatDayRange(brief.weather.heatSpikeDays)}`,
      summary: brief.weather.summary,
      urgencyScore: 86,
      expiresAt: null,
      seasonalTheme: "heat_wave",
    });
  } else if (brief.weather.heavyPrecipDays.length) {
    out.push({
      id: `area_rain_${brief.generatedAt.slice(0, 10)}`,
      zipCode,
      niche: brief.niche,
      signalType: "weather",
      headline: `Heavy rain ${formatDayRange(brief.weather.heavyPrecipDays)}`,
      summary: brief.weather.summary,
      urgencyScore: 78,
      expiresAt: null,
      seasonalTheme: "flood_watch",
    });
  }
  for (const item of brief.holidays.items.slice(0, 2)) {
    out.push({
      id: item.id,
      zipCode,
      niche: brief.niche,
      signalType: "holiday",
      headline: item.name,
      summary: item.tradeHook,
      urgencyScore: 65,
      expiresAt: null,
      seasonalTheme: item.theme,
    });
  }
  for (const milestone of brief.holidays.tradeMilestones.slice(0, 1)) {
    out.push({
      id: `trade_${milestone.id}`,
      zipCode,
      niche: brief.niche,
      signalType: "seasonal",
      headline: milestone.headline,
      summary: `Seasonal ${brief.niche} push for ${brief.city}.`,
      urgencyScore: 55,
      expiresAt: null,
      seasonalTheme: milestone.theme,
    });
  }
  if (brief.competitors.gaps.length) {
    out.push({
      id: `comp_edge_${brief.city}_${brief.niche}`.replace(/\s+/g, "_").slice(0, 48),
      zipCode,
      niche: brief.niche,
      signalType: "manual",
      headline: "Win the local booking race",
      summary: brief.competitors.gaps.join(" · "),
      urgencyScore: 50,
      expiresAt: null,
      seasonalTheme: "social_proof",
    });
  }
  return out;
}

const COLLAGE_ROTATION: SheetTileCategory[] = ["before_after", "emergency", "seasonal", "maintenance", "trust"];

/** Plumbing: sheet2 storms/holidays, sheet3 competitor/quiet, sheet1 default. Electrical/barber: sheet2 weather/holiday, sheet1 default/gaps. */
export function collageSheetIdForBrief(brief: AreaStatusBrief): CollageSheetId {
  const urgentWeather =
    brief.weather.freezeRiskDays.length > 0 ||
    brief.weather.heatSpikeDays.length > 0 ||
    brief.weather.heavyPrecipDays.length > 0 ||
    brief.holidays.items.length > 0;
  if (brief.niche === "electrical") {
    if (urgentWeather || brief.holidays.items.length > 0) return "electrical2";
    return "electrical";
  }
  if (brief.niche === "barber") {
    if (urgentWeather || brief.holidays.items.length > 0) return "barber2";
    return "barber";
  }
  if (brief.niche === "tattoo") {
    if (urgentWeather || brief.holidays.items.length > 0) return "tattoo_seasonal";
    return "tattoo";
  }
  if (brief.niche === "hvac") {
    if (urgentWeather || brief.holidays.items.length > 0) return "hvac2";
    return "hvac";
  }
  if (brief.niche === "auto") {
    if (urgentWeather || brief.holidays.items.length > 0) return "auto_repair2";
    return "auto_repair";
  }
  if (brief.niche === "fishing_guide") {
    const seasonalSheet =
      urgentWeather ||
      brief.holidays.items.length > 0 ||
      brief.holidays.tradeMilestones.length > 0;
    if (seasonalSheet) return "fishing_guide2";
    return "fishing_guide";
  }
  if (brief.niche === "hunting_guide") {
    const seasonalSheet =
      urgentWeather ||
      brief.holidays.items.length > 0 ||
      brief.holidays.tradeMilestones.length > 0;
    if (seasonalSheet) return "hunting_guide2";
    return "hunting_guide";
  }
  if (brief.niche !== "plumbing") return "plumbing";
  if (urgentWeather) return "plumbing2";
  const mildDesk =
    brief.competitors.gaps.length > 0 || /quiet weather|no major weather triggers/i.test(brief.weather.summary);
  if (mildDesk) return "plumbing3";
  return "plumbing";
}

function seasonalCollageSheetId(niche: DemandNiche): string | undefined {
  const map: Partial<Record<DemandNiche, string>> = {
    plumbing: "plumbing2",
    electrical: "electrical2",
    barber: "barber2",
    tattoo: "tattoo_seasonal",
    hvac: "hvac2",
    auto: "auto_repair2",
    fishing_guide: "fishing_guide2",
    hunting_guide: "hunting_guide2",
  };
  return map[niche];
}

function sheetIdForOccasion(
  brief: AreaStatusBrief,
  occasion: { collageCategory: SheetTileCategory },
  defaultSheet: string | undefined,
): string | undefined {
  if (occasion.collageCategory === "seasonal") {
    return seasonalCollageSheetId(brief.niche) ?? defaultSheet;
  }
  return defaultSheet;
}

type OccasionPlan = {
  occasionRank: OccasionRank;
  collageCategory: SheetTileCategory;
  seasonalTheme: string;
  headline: string;
  summary: string;
  urgencyScore: number;
  signalType: DemandSignalType;
};

function holidaysWithinDays(brief: AreaStatusBrief, days: number, now: Date): AreaHolidayBrief["items"] {
  const horizon = now.getTime() + days * MS_DAY;
  return brief.holidays.items.filter((row) => {
    const when = Date.parse(`${row.date}T12:00:00.000Z`);
    return Number.isFinite(when) && when >= now.getTime() && when <= horizon;
  });
}

function buildWeatherOccasions(brief: AreaStatusBrief): OccasionPlan[] {
  const out: OccasionPlan[] = [];
  if (brief.weather.freezeRiskDays.length) {
    out.push({
      occasionRank: 1,
      collageCategory: "emergency",
      seasonalTheme: "freeze_watch",
      headline: brief.weather.headline.startsWith("Freeze") ? brief.weather.headline : `Freeze risk ${formatDayRange(brief.weather.freezeRiskDays)}`,
      summary: brief.weather.summary,
      urgencyScore: 90,
      signalType: "weather",
    });
  }
  if (brief.weather.heavyPrecipDays.length) {
    out.push({
      occasionRank: 1,
      collageCategory: "emergency",
      seasonalTheme: "flood_watch",
      headline: `Heavy rain ${formatDayRange(brief.weather.heavyPrecipDays)}`,
      summary: brief.weather.summary,
      urgencyScore: 85,
      signalType: "weather",
    });
  }
  if (brief.weather.highWindDays.length) {
    out.push({
      occasionRank: 1,
      collageCategory: "emergency",
      seasonalTheme: "wind_gust",
      headline: `Wind gusts ${formatDayRange(brief.weather.highWindDays)}`,
      summary: brief.weather.summary,
      urgencyScore: 82,
      signalType: "weather",
    });
  }
  if (brief.weather.heatSpikeDays.length && (brief.niche === "hvac" || brief.niche === "electrical")) {
    out.push({
      occasionRank: 1,
      collageCategory: "emergency",
      seasonalTheme: "heat_wave",
      headline: `Heat spike ${formatDayRange(brief.weather.heatSpikeDays)}`,
      summary: brief.weather.summary,
      urgencyScore: 86,
      signalType: "weather",
    });
  }
  return out;
}

function buildHolidayOccasions(brief: AreaStatusBrief, now: Date): OccasionPlan[] {
  return holidaysWithinDays(brief, 7, now).map((item) => ({
    occasionRank: 2 as OccasionRank,
    collageCategory: "seasonal" as SheetTileCategory,
    seasonalTheme: item.theme,
    headline: item.name,
    summary: item.tradeHook,
    urgencyScore: 70,
    signalType: "holiday" as DemandSignalType,
  }));
}

function buildCompetitorOccasions(brief: AreaStatusBrief): OccasionPlan[] {
  if (!brief.competitors.gaps.length) return [];
  return brief.competitors.gaps.slice(0, 2).map((gap, index) => ({
    occasionRank: 3 as OccasionRank,
    collageCategory: "social_proof" as SheetTileCategory,
    seasonalTheme: index === 0 ? "competitor_gap" : "social_proof",
    headline: index === 0 ? "Win the local booking race" : gap,
    summary: gap,
    urgencyScore: 55,
    signalType: "manual" as DemandSignalType,
  }));
}

function buildEvergreenOccasions(brief: AreaStatusBrief): OccasionPlan[] {
  return COLLAGE_ROTATION.map((category, index) => {
    const theme =
      category === "emergency"
        ? "emergency_readiness"
        : category === "seasonal"
          ? "seasonal_checkup"
          : category === "trust"
            ? "social_proof"
            : category === "before_after"
              ? "proof_of_work"
              : "maintenance_window";
    return {
      occasionRank: 4 as OccasionRank,
      collageCategory: category,
      seasonalTheme: theme,
      headline:
        category === "before_after"
          ? `${brief.city} craftsmanship on display`
          : `${brief.city} ${brief.niche} — book this week`,
      summary: brief.competitors.summary || brief.weather.summary,
      urgencyScore: 30 + index,
      signalType: "seasonal" as DemandSignalType,
    };
  });
}

function prioritizedOccasions(brief: AreaStatusBrief, now: Date): OccasionPlan[] {
  const weather = severeWeatherActive(brief) ? buildWeatherOccasions(brief) : [];
  const holidays = buildHolidayOccasions(brief, now);
  const competitors = buildCompetitorOccasions(brief);
  const evergreen = buildEvergreenOccasions(brief);
  return [...weather, ...holidays, ...competitors, ...evergreen];
}

/** Seven collage slots: local post dates, strict occasion priority, and fresh sheet tiles. */
export function planCollageWeek(brief: AreaStatusBrief, slotCountOrOptions: number | PlanCollageWeekOptions = 7): CollageWeekSlot[] {
  const options: PlanCollageWeekOptions =
    typeof slotCountOrOptions === "number" ? { slotCount: slotCountOrOptions } : slotCountOrOptions;
  const slotCount = options.slotCount ?? 7;
  const now = options.now ?? new Date(brief.generatedAt);
  const timeZone = resolveTenantTimeZone(brief.state);
  const sheetId =
    brief.niche === "plumbing" ||
    brief.niche === "electrical" ||
    brief.niche === "barber" ||
    brief.niche === "tattoo" ||
    brief.niche === "hvac" ||
    brief.niche === "auto" ||
    brief.niche === "fishing_guide" ||
    brief.niche === "hunting_guide"
      ? collageSheetIdForBrief(brief)
      : undefined;
  const postDates = weekScheduleLocalDates(now, slotCount, timeZone);
  const occasions = prioritizedOccasions(brief, now);
  const blocked = new Set((options.recentTileIds ?? []).filter(Boolean));
  const scheduled: CollageWeekSlot[] = [];
  for (let index = 0; index < slotCount; index++) {
    const occasion = occasions[index] ?? occasions[occasions.length - 1]!;
    const postDate = postDates[index] ?? postDates[postDates.length - 1] ?? localDateYmd(now, timeZone);
    const daySeed = Number(postDate.replace(/-/g, "").slice(0, 8)) + index;
    const seasonTravel = travelContextForYmd(postDate, timeZone);
    const pick = selectSheetTile({
      niche: brief.niche,
      recentTileIds: options.recentTileIds,
      excludeTileIds: [...blocked],
      preferredSheetId: sheetIdForOccasion(brief, occasion, sheetId),
      collageCategory: occasion.collageCategory,
      daySeed,
      seasonTravel,
    });
    if (pick) blocked.add(pick.tile.id);
    scheduled.push({
      collageCategory: occasion.collageCategory,
      seasonalTheme: occasion.seasonalTheme,
      headline: occasion.headline,
      summary: occasion.summary,
      urgencyScore: occasion.urgencyScore,
      signalType: occasion.signalType,
      sheetId,
      postDate,
      occasionRank: occasion.occasionRank,
      tileId: pick?.tile.id,
      stillUrl: pick ? sheetTileUrl(pick.tile, brief.niche) : undefined,
    });
  }
  return scheduled;
}

/** Maps staged post theme (+ niche) to collage tile category for still selection. */
export function collageCategoryForPostTheme(theme: string, niche: DemandNiche): SheetTileCategory {
  return categoryForTheme(theme, niche);
}

function categoryForTheme(theme: string, niche: DemandNiche): SheetTileCategory {
  if (/freeze|flood|storm|heat|emergency|urgent|after_hours|after-hours|slab|burst|pipe/.test(theme)) {
    return "emergency";
  }
  if (/holiday|season|peak|school|travel/.test(theme)) return "seasonal";
  if (/social|proof|trust|review|comp_edge|competitor/.test(theme)) return "social_proof";
  if (/maint|checkup|filter/.test(theme)) return "maintenance";
  if (niche === "auto" && /fleet/.test(theme)) return "fleet" as SheetTileCategory;
  return "before_after";
}