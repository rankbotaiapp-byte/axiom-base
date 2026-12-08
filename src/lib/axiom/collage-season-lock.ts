/**
 * Season / holiday collage tile metadata, date context, and caption lock checks.
 * Pure module — used by verify-autopilot-seasonal-lock and unit tests.
 */

import {
  ALL_SHEETS,
  type SheetSeasonWindow,
  type SheetTile,
  type SheetTileCategory,
} from "../../config/niche-sheets.ts";
import type { AreaStatusBrief } from "./area-intelligence.ts";
import { collageSheetIdForBrief } from "./area-intelligence.ts";

export type CollageSeasonWindow = SheetSeasonWindow;

export type TileSeasonProfile = {
  tileId: string;
  sheetId: string;
  category: SheetTileCategory;
  subject: string;
  headline: string;
  windows: CollageSeasonWindow[];
  subjectKeywords: string[];
};

export type TravelDateContext = {
  ymd: string;
  label: string;
  timeZone: string;
  activeWindows: CollageSeasonWindow[];
};

const STOPWORDS = new Set([
  "a",
  "an",
  "the",
  "and",
  "or",
  "for",
  "to",
  "in",
  "on",
  "at",
  "your",
  "before",
  "after",
  "with",
  "—",
  "–",
  "-",
]);

const WINDOW_RULES: ReadonlyArray<{ window: CollageSeasonWindow; re: RegExp }> = [
  {
    window: "holiday",
    re: /\b(holiday|christmas|festive|guests arrive|gift session|decorated barbershop|father-and-son holiday|night out|formal pompadour)\b/i,
  },
  {
    window: "winter",
    re: /\b(winter|freeze|frost|snow|cold snap|cold hits|cold-start|furnace|no-heat|steelhead|grey-blue river|hose bib|interlock kit.*snow|hot-oil|eucalyptus|sleeve planning|waterfowl|marsh blind)\b/i,
  },
  {
    window: "summer",
    re: /\b(summer|heat wave|heat waves|hot day|golden hour|ac disconnect|condenser|peak summer|high-and-tight summer|dry-fly|warm summer|summer riffles|cool air|heat spike)\b/i,
  },
  {
    window: "spring",
    re: /\b(spring|runoff|rainwater|french drain|spring chrome|spring mist|spring drift|blooming green spring)\b/i,
  },
  {
    window: "fall",
    re: /\b(fall|autumn|back-to-school|golden autumn|fall coho|fall float|leaves drop|autumn leaves|autumn portrait|frosted timber|fall bugle|peak rut)\b/i,
  },
];

/** Manual fixes when headline/prompt copy spans multiple seasons ambiguously. */
const TILE_WINDOW_OVERRIDES: Readonly<Record<string, readonly CollageSeasonWindow[]>> = {
  tattoo_seasonal_r2_c1: ["winter", "evergreen"],
  plumbing3_r2_c2: ["spring", "fall", "evergreen"],
  electrical2_r2_c0: ["summer", "spring", "evergreen"],
  plumbing2_r1_c2: ["summer", "evergreen"],
  barber2_r0_c2: ["holiday", "evergreen"],
  barber2_r1_c2: ["summer", "evergreen"],
  plumbing_r3_c2: ["winter", "spring", "summer", "fall", "evergreen"],
  hunting_guide2_r2_c1: ["fall"],
  hvac2_r0_c2: ["summer", "evergreen"],
};

type TimedSeasonWindow = Exclude<CollageSeasonWindow, "evergreen">;

const OPPOSED_WINDOWS: ReadonlyArray<readonly [TimedSeasonWindow, TimedSeasonWindow]> = [
  ["winter", "summer"],
  ["holiday", "summer"],
];

export const SEASONAL_TRAVEL_DATES: readonly TravelDateContext[] = [
  {
    ymd: "2026-12-18",
    label: "Winter / Holiday",
    timeZone: "America/Los_Angeles",
    activeWindows: ["winter", "holiday"],
  },
  {
    ymd: "2026-04-15",
    label: "Spring",
    timeZone: "America/Los_Angeles",
    activeWindows: ["spring"],
  },
  {
    ymd: "2026-07-18",
    label: "Peak Summer",
    timeZone: "America/Los_Angeles",
    activeWindows: ["summer"],
  },
  {
    ymd: "2026-10-20",
    label: "Fall",
    timeZone: "America/Los_Angeles",
    activeWindows: ["fall"],
  },
];

function haystack(tile: SheetTile): string {
  return `${tile.promptContext} ${tile.defaultHeadline}`.toLowerCase();
}

export function inferSeasonWindows(tile: SheetTile): CollageSeasonWindow[] {
  const override = TILE_WINDOW_OVERRIDES[tile.id];
  if (override?.length) return [...override];
  if (tile.seasonWindows?.length) return [...tile.seasonWindows];
  const text = haystack(tile);
  const windows = new Set<CollageSeasonWindow>();
  for (const rule of WINDOW_RULES) {
    if (rule.re.test(text)) windows.add(rule.window);
  }
  if (tile.category === "emergency") {
    if (/\b(freeze|frost|ice)\b/i.test(text)) windows.add("winter");
    if (/\b(heat|ac|condenser)\b/i.test(text)) windows.add("summer");
    if (/\b(flood|rain|storm)\b/i.test(text)) {
      windows.add("spring");
      windows.add("fall");
    }
  }
  if (!windows.size) {
    if (tile.category === "seasonal") return ["evergreen"];
    return ["evergreen"];
  }
  return [...windows];
}

export function subjectKeywordsForTile(tile: SheetTile): string[] {
  if (tile.visualKeywords?.length) return [...tile.visualKeywords];
  const fromHeadline = tile.defaultHeadline
    .toLowerCase()
    .replace(/[^\w\s'-]/g, " ")
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length > 2 && !STOPWORDS.has(w));
  const fromPrompt = tile.promptContext
    .toLowerCase()
    .replace(/[^\w\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 4 && !STOPWORDS.has(w))
    .slice(0, 6);
  return [...new Set([...fromHeadline, ...fromPrompt])].slice(0, 12);
}

export function tileSeasonProfile(tile: SheetTile): TileSeasonProfile {
  return {
    tileId: tile.id,
    sheetId: tile.sheetId,
    category: tile.category,
    subject: tile.promptContext,
    headline: tile.defaultHeadline,
    windows: inferSeasonWindows(tile),
    subjectKeywords: subjectKeywordsForTile(tile),
  };
}

export function listSeasonalTilesMissingMetadata(): string[] {
  const missing: string[] = [];
  for (const sheet of ALL_SHEETS) {
    for (const tile of sheet.tiles) {
      if (tile.category !== "seasonal") continue;
      const windows = inferSeasonWindows(tile);
      const keywords = subjectKeywordsForTile(tile);
      const timed = windows.filter((w) => w !== "evergreen");
      if (!timed.length && !tile.seasonWindows?.length && !TILE_WINDOW_OVERRIDES[tile.id]) {
        missing.push(tile.id);
      }
      if (keywords.length < 2) missing.push(`${tile.id}:keywords`);
    }
  }
  return [...new Set(missing)];
}

function windowsConflict(tileWindows: readonly CollageSeasonWindow[], active: readonly CollageSeasonWindow[]): boolean {
  if (tileWindows.includes("evergreen") || !tileWindows.length) return false;
  const tileOnly = tileWindows.filter((w): w is TimedSeasonWindow => w !== "evergreen");
  const activeOnly = active.filter((w): w is TimedSeasonWindow => w !== "evergreen");
  if (!tileOnly.length) return false;
  const intersects = tileOnly.some((w) => activeOnly.includes(w));
  if (intersects) return false;
  for (const [a, b] of OPPOSED_WINDOWS) {
    if (tileOnly.includes(a) && activeOnly.includes(b)) return true;
    if (tileOnly.includes(b) && activeOnly.includes(a)) return true;
  }
  const exclusiveSummer = tileOnly.every((w) => w === "summer");
  const exclusiveWinter = tileOnly.every((w) => w === "winter" || w === "holiday");
  if (exclusiveSummer && (activeOnly.includes("winter") || activeOnly.includes("holiday"))) return true;
  if (exclusiveWinter && activeOnly.includes("summer")) return true;
  return !intersects;
}

/** Map a local post date to the season windows Autopilot should honor. */
export function travelContextForYmd(ymd: string, timeZone = "America/Los_Angeles"): TravelDateContext {
  const month = Number(ymd.slice(5, 7));
  const day = Number(ymd.slice(8, 10));
  if (month === 12 || (month === 11 && day >= 20)) {
    return { ymd, label: "Winter / Holiday", timeZone, activeWindows: ["winter", "holiday"] };
  }
  if (month === 1 || month === 2) {
    return { ymd, label: "Winter", timeZone, activeWindows: ["winter"] };
  }
  if (month >= 3 && month <= 5) {
    return { ymd, label: "Spring", timeZone, activeWindows: ["spring"] };
  }
  if (month >= 6 && month <= 8) {
    return { ymd, label: "Peak Summer", timeZone, activeWindows: ["summer"] };
  }
  return { ymd, label: "Fall", timeZone, activeWindows: ["fall"] };
}

export function tileMatchesTravelDate(profile: TileSeasonProfile, travel: TravelDateContext): { ok: boolean; detail: string } {
  const timed = profile.windows.filter((w) => w !== "evergreen");
  if (!timed.length) return { ok: true, detail: "evergreen tile" };
  const conflict = windowsConflict(profile.windows, travel.activeWindows);
  if (conflict) {
    return {
      ok: false,
      detail: `tile windows [${profile.windows.join(",")}] vs travel [${travel.activeWindows.join(",")}]`,
    };
  }
  return { ok: true, detail: `windows [${profile.windows.join(",")}]` };
}

const OPPOSING_CAPTION_TERMS: ReadonlyArray<{ forWindows: CollageSeasonWindow[]; re: RegExp }> = [
  {
    forWindows: ["summer"],
    re: /\b(freeze|frost|snow|winter steelhead|holiday party fade|christmas|father-and-son holiday|winter beard|eucalyptus winter)\b/i,
  },
  {
    forWindows: ["winter", "holiday"],
    re: /\b(summer high-and-tight|heat wave|ac disconnect|dry-fly cast|warm summer dusk|peak summer)\b/i,
  },
  {
    forWindows: ["spring"],
    re: /\b(winter steelhead|holiday gift session|christmas tree)\b/i,
  },
  {
    forWindows: ["fall"],
    re: /\b(summer leap|spring chrome|spring mist)\b/i,
  },
];

export function captionLockedToTile(
  caption: string,
  profile: TileSeasonProfile,
  travel: TravelDateContext,
): { ok: boolean; detail: string } {
  const hay = caption.toLowerCase();
  if (!hay.trim()) return { ok: false, detail: "empty caption" };
  const headlineChunk = profile.headline.toLowerCase().slice(0, 28);
  const headlineWords = profile.headline
    .toLowerCase()
    .replace(/[^\w\s'-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOPWORDS.has(w));
  const keywordHits = profile.subjectKeywords.filter((kw) => hay.includes(kw.toLowerCase()));
  const wordHits = headlineWords.filter((w) => hay.includes(w));
  const tileLocked =
    (headlineChunk.length >= 10 && hay.includes(headlineChunk.slice(0, Math.min(18, headlineChunk.length)))) ||
    wordHits.length >= 2 ||
    keywordHits.length >= 2;
  if (!tileLocked) {
    return {
      ok: false,
      detail: `caption missing tile hooks (headline words ${wordHits.length}, keywords ${keywordHits.length})`,
    };
  }
  for (const row of OPPOSING_CAPTION_TERMS) {
    if (row.forWindows.some((w) => travel.activeWindows.includes(w)) && row.re.test(caption)) {
      return { ok: false, detail: `opposing-season phrase in caption for ${travel.label}` };
    }
  }
  if (/\b202[0-5]\b/.test(caption)) {
    return { ok: false, detail: "stale year in caption" };
  }
  return { ok: true, detail: `hooks: ${(wordHits[0] ?? keywordHits[0] ?? "headline").slice(0, 24)}` };
}

export function briefReflectsTravelDate(
  brief: AreaStatusBrief,
  travel: TravelDateContext,
  sheetId: string | undefined,
): { ok: boolean; detail: string } {
  const month = Number(travel.ymd.slice(5, 7));
  const urgentWeather =
    brief.weather.freezeRiskDays.length > 0 ||
    brief.weather.heatSpikeDays.length > 0 ||
    brief.weather.heavyPrecipDays.length > 0 ||
    brief.holidays.items.length > 0;

  if (travel.activeWindows.includes("winter") || travel.activeWindows.includes("holiday")) {
    const winterSignal =
      brief.weather.freezeRiskDays.length > 0 ||
      brief.holidays.items.length > 0 ||
      brief.holidays.tradeMilestones.length > 0 ||
      month === 12;
    if (!winterSignal) return { ok: false, detail: "brief missing winter/holiday signals" };
  }
  if (travel.activeWindows.includes("summer")) {
    const summerSignal = brief.weather.heatSpikeDays.length > 0 || month >= 6 && month <= 8;
    if (!summerSignal) return { ok: false, detail: "brief missing summer signals" };
  }
  if (travel.activeWindows.includes("spring") && month >= 3 && month <= 5) {
    if (!brief.weather.headline) return { ok: false, detail: "brief missing weather headline" };
  }
  if (travel.activeWindows.includes("fall") && month >= 9 && month <= 11) {
    if (!brief.weather.headline) return { ok: false, detail: "brief missing weather headline" };
  }

  const routed = sheetId ?? collageSheetIdForBrief(brief);
  const seasonalSheets = new Set([
    "plumbing2",
    "plumbing3",
    "electrical2",
    "barber2",
    "hvac2",
    "auto_repair2",
    "tattoo_seasonal",
    "fishing_guide2",
    "hunting_guide2",
  ]);
  if (travel.activeWindows.includes("winter") || travel.activeWindows.includes("holiday")) {
    if (urgentWeather && !seasonalSheets.has(routed)) {
      return { ok: false, detail: `expected seasonal sheet, got ${routed}` };
    }
  }
  return { ok: true, detail: `${brief.weather.headline.slice(0, 48)} · sheet ${routed}` };
}

export function detectedSeasonLabel(brief: AreaStatusBrief, travel: TravelDateContext): string {
  if (brief.holidays.items.length) return `${travel.label} (${brief.holidays.items[0]!.name})`;
  if (brief.weather.freezeRiskDays.length) return `${travel.label} (freeze watch)`;
  if (brief.weather.heatSpikeDays.length) return `${travel.label} (heat spike)`;
  return travel.label;
}