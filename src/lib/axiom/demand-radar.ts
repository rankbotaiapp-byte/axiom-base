/**
 * Weekly seasonal / weather demand radar — pure staging rules.
 * NOAA I/O lives in demand-radar.server.ts.
 */

import { createHash, randomBytes } from "node:crypto";
import type { AreaStatusBrief } from "./area-intelligence.ts";
import { sheetTileById, sheetTileUrl } from "../../config/niche-sheets.ts";
import {
  collageCategoryForPostTheme,
  collageSheetIdForBrief,
  localDateYmd,
  planCollageWeek,
  resolveTenantTimeZone,
  TILE_RECENCY_EXCLUSION_DAYS,
} from "./area-intelligence.ts";
import { buildChannelReadyPayloads } from "./autopilot-publish.ts";
import { inferCollageCategoryFromCaption, selectSheetTile } from "./sheet-tiles.ts";
import { nationalDigits } from "./axiom-business-number.ts";
import { seasonalTrades } from "./growth-engine.ts";
import { buildTenantSocialProofCaption, formatCaptionPhone } from "./conversion-copy.ts";

export const DEMAND_NICHES = [
  "plumbing",
  "electrical",
  "hvac",
  "barber",
  "auto",
  "tattoo",
  "fishing_guide",
  "hunting_guide",
] as const;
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
};

export type ApprovalAreaBriefSnapshot = {
  contractorSummary: string;
  hooks: string[];
  weatherHeadline: string;
  holidayHeadline: string;
  competitorHeadline: string;
  generatedAt: string;
};

export type SocialChannelHealthRow = {
  channel: string;
  connected: boolean;
  status: string;
  expiresAt: string | null;
  expiresWithinDays: boolean;
};

export type ApprovalPack = {
  slug: string;
  shopName: string;
  token: string;
  posts: ApprovalPost[];
  areaBrief?: ApprovalAreaBriefSnapshot;
  connectedChannels?: SocialChannelHealthRow[];
};

export type StagedWeeklyPost = {
  caption: string;
  seasonalTheme: string;
  scheduledFor: string;
  sourceVideoHash: string;
  demandSignalId: string;
  clipHint: "klap" | "opusclip" | "studio";
  channels: Array<"facebook" | "instagram" | "gbp">;
  collageCategory?: string;
  /** Niche grid sheet id when AreaStatusBrief routes tiles (e.g. fishing_guide / fishing_guide2). */
  sheetId?: string;
  postDateLocal: string;
  occasionRank?: number;
  tileId?: string;
  stillUrl?: string;
  channelPayloads?: ReturnType<typeof buildChannelReadyPayloads>;
};

export function isDemandNiche(value: string): value is DemandNiche {
  return (DEMAND_NICHES as readonly string[]).includes(value);
}

export function normalizeDemandNiche(raw: string | null | undefined): DemandNiche {
  const key = String(raw || "").toLowerCase();
  if (key.includes("electric")) return "electrical";
  if (key.includes("hvac") || key.includes("heat") || key.includes("cool")) return "hvac";
  if (key.includes("barber") || key.includes("salon")) return "barber";
  if (key.includes("tattoo") || key.includes("ink") || key.includes("piercing")) return "tattoo";
  if (key.includes("auto") || key.includes("mechanic")) return "auto";
  if (
    key.includes("fish") ||
    key.includes("fly_fish") ||
    key === "river_guide" ||
    key.includes("fishing_charter") ||
    key.includes("guided_fish")
  ) {
    return "fishing_guide";
  }
  if (
    key.includes("hunt") ||
    key === "outfitter" ||
    key.includes("big_game") ||
    key.includes("guided_hunt") ||
    key.includes("hunting_outfitter")
  ) {
    return "hunting_guide";
  }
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
  /** Live local hooks from Open-Meteo, holidays, and competitor desk. */
  areaBrief?: AreaStatusBrief | null;
  /** Tile ids already used inside {@link TILE_RECENCY_EXCLUSION_DAYS} days. */
  recentTileIds?: string[];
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
  const areaSlots = input.areaBrief
    ? planCollageWeek(input.areaBrief, {
        slotCount: WEEKLY_POST_MAX,
        now,
        recentTileIds: input.recentTileIds,
      })
    : null;
  const areaSignals: DemandSignal[] = areaSlots
    ? areaSlots.map((slot, index) => ({
        id: `area_slot_${index}_${slot.seasonalTheme}`,
        zipCode: input.zipCode,
        niche: input.niche,
        signalType: slot.signalType,
        headline: slot.headline,
        summary: slot.summary,
        urgencyScore: slot.urgencyScore,
        expiresAt: null,
        seasonalTheme: slot.seasonalTheme,
      }))
    : [];
  const pool = [...areaSignals, ...ranked.filter((row) => row.niche === input.niche), evergreen, ...ranked];
  const timeZone = resolveTenantTimeZone(input.state);
  const staged: StagedWeeklyPost[] = [];
  for (let index = 0; index < WEEKLY_POST_MAX; index++) {
    const collageSlot = areaSlots?.[index];
    const postDateLocal = collageSlot?.postDate ?? localDateYmd(new Date(now.getTime() + (index + 1) * 86_400_000), timeZone);
    const when = new Date(`${postDateLocal}T17:00:00.000Z`);
    const signal = pool[index % pool.length] || evergreen;
    const theme = collageSlot?.seasonalTheme || signal.seasonalTheme || seasonalThemeFor(now, input.state, input.niche);
    const headline = collageSlot?.headline || signal.headline;
    const hash = sourceVideoHash([
      input.shopId,
      input.niche,
      theme,
      headline,
      postDateLocal,
      collageSlot?.tileId ?? "",
    ]);
    if (seen.has(hash)) continue;
    seen.add(hash);
    const caption = captionForPost({
      shopName: input.shopName,
      city: input.city,
      niche: input.niche,
      theme,
      headline,
      bookUrl,
      tenantPhone: input.tenantPhone,
      proofSummary: proofs.length > 0 ? proofs[index % proofs.length] : "",
      liveSignal: signal.id !== evergreen.id,
    });
    let tileId = collageSlot?.tileId;
    let stillUrl = collageSlot?.stillUrl ?? "";
    const wantCategory =
      inferCollageCategoryFromCaption(caption) ?? collageCategoryForPostTheme(theme, input.niche);
    const usedTiles = [
      ...(input.recentTileIds ?? []),
      ...staged.map((row) => row.tileId).filter((id): id is string => Boolean(id)),
    ];
    if (wantCategory && tileId) {
      const current = sheetTileById(tileId);
      if (current && current.tile.category !== wantCategory) {
        const repick = selectSheetTile({
          niche: input.niche,
          recentTileIds: usedTiles,
          excludeTileIds: [tileId, ...usedTiles],
          preferredSheetId:
            collageSlot?.sheetId ??
            (input.areaBrief ? collageSheetIdForBrief(input.areaBrief) : undefined),
          collageCategory: wantCategory,
          daySeed: Number(postDateLocal.replace(/-/g, "")) + index,
        });
        if (repick) {
          tileId = repick.tile.id;
          stillUrl = sheetTileUrl(repick.tile, input.niche);
        }
      }
    }
    staged.push({
      caption,
      seasonalTheme: theme,
      scheduledFor: when.toISOString(),
      sourceVideoHash: hash,
      demandSignalId: signal.id,
      clipHint: index % 3 === 0 ? "studio" : index % 3 === 1 ? "klap" : "opusclip",
      channels: ["facebook", "instagram", "gbp"],
      collageCategory: collageSlot?.collageCategory,
      sheetId:
        collageSlot?.sheetId ??
        (input.areaBrief &&
        (input.niche === "plumbing" ||
          input.niche === "electrical" ||
          input.niche === "barber" ||
          input.niche === "tattoo" ||
          input.niche === "hvac" ||
          input.niche === "auto" ||
          input.niche === "fishing_guide" ||
          input.niche === "hunting_guide")
          ? collageSheetIdForBrief(input.areaBrief)
          : undefined),
      postDateLocal,
      occasionRank: collageSlot?.occasionRank,
      tileId,
      stillUrl: stillUrl || undefined,
      channelPayloads: stillUrl
        ? buildChannelReadyPayloads({
            stillUrl,
            caption,
            bookUrl,
            claimUrl: bookUrl,
            origin: input.origin,
          })
        : undefined,
    });
  }
  return staged.slice(0, WEEKLY_POST_MAX);
}

export function approvalBriefSnapshot(brief: AreaStatusBrief): ApprovalAreaBriefSnapshot {
  return {
    contractorSummary: brief.contractorSummary,
    hooks: brief.hooks,
    weatherHeadline: brief.weather.headline,
    holidayHeadline: brief.holidays.headline,
    competitorHeadline: brief.competitors.headline,
    generatedAt: brief.generatedAt,
  };
}

export function ownerApprovalSms(input: { shopName: string; count: number; approveUrl: string }): string {
  const shop = input.shopName.replace(/\s+/g, " ").trim() || "your shop";
  return `${shop}: ${input.count} weekly posts are waiting. 1-tap approve (or swap/edit captions): ${input.approveUrl}`;
}
