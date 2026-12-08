/**
 * Seasonal time-travel lock: collage tile + caption must match injected LA calendar date.
 *
 *   npm run verify:autopilot-seasonal
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sheetTileById } from "../src/config/niche-sheets.ts";
import { SOCIAL_PUBLISH_TARGETS } from "../src/lib/axiom/autopilot-publish.ts";
import {
  buildCompetitorBrief,
  buildHolidayBrief,
  buildWeatherBrief,
  collageSheetIdForBrief,
  localDateYmd,
  planCollageWeek,
  resolveTenantTimeZone,
  type AreaStatusBrief,
  type AreaWeatherDay,
} from "../src/lib/axiom/area-intelligence.ts";
import {
  briefReflectsTravelDate,
  captionLockedToTile,
  detectedSeasonLabel,
  listSeasonalTilesMissingMetadata,
  SEASONAL_TRAVEL_DATES,
  tileMatchesTravelDate,
  tileSeasonProfile,
  type TravelDateContext,
} from "../src/lib/axiom/collage-season-lock.ts";
import { normalizeDemandNiche } from "../src/lib/axiom/demand-radar.ts";
import { buildSheetDryRunPreview, type ChannelPermission as GatePerm } from "../src/lib/axiom/sheet-tiles.ts";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = path.join(ROOT, "test-results", "autopilot-audit");
const OUT_REPORT = path.join(OUT_DIR, "SEASONAL-LOCK-REPORT.md");

const CANONICAL_NICHES = [
  "plumbing",
  "electrical",
  "hvac",
  "auto_repair",
  "barber",
  "tattoo",
  "fishing_guide",
  "hunting_guide",
] as const;

type CanonicalNiche = (typeof CANONICAL_NICHES)[number];

type TenantProfile = {
  niche: CanonicalNiche;
  shopId: string;
  slug: string;
  shopName: string;
  city: string;
  county: string;
  state: "OR";
  coords: { lat: number; lng: number };
};

const TENANTS: TenantProfile[] = [
  {
    niche: "plumbing",
    shopId: "season_stedfast_plumbing",
    slug: "stedfast-plumbing-drain",
    shopName: "Stedfast Plumbing & Drain",
    city: "Grants Pass",
    county: "Josephine",
    state: "OR",
    coords: { lat: 42.439, lng: -123.327 },
  },
  {
    niche: "electrical",
    shopId: "season_grants_electric",
    slug: "grants-pass-electric",
    shopName: "Grants Pass Electric",
    city: "Grants Pass",
    county: "Josephine",
    state: "OR",
    coords: { lat: 42.441, lng: -123.325 },
  },
  {
    niche: "hvac",
    shopId: "season_rogue_hvac",
    slug: "axiom-audit-hvac",
    shopName: "Rogue Valley Comfort HVAC",
    city: "Medford",
    county: "Jackson",
    state: "OR",
    coords: { lat: 42.3265, lng: -122.8756 },
  },
  {
    niche: "auto_repair",
    shopId: "season_rogue_auto",
    slug: "axiom-audit-auto-repair",
    shopName: "Rogue Auto & Diesel",
    city: "Medford",
    county: "Jackson",
    state: "OR",
    coords: { lat: 42.33, lng: -122.87 },
  },
  {
    niche: "barber",
    shopId: "season_downtown_barber",
    slug: "axiom-audit-barber",
    shopName: "Downtown Medford Barber",
    city: "Medford",
    county: "Jackson",
    state: "OR",
    coords: { lat: 42.328, lng: -122.872 },
  },
  {
    niche: "tattoo",
    shopId: "season_ink_rogue",
    slug: "axiom-audit-tattoo",
    shopName: "Ink Rogue Tattoo Studio",
    city: "Grants Pass",
    county: "Josephine",
    state: "OR",
    coords: { lat: 42.438, lng: -123.33 },
  },
  {
    niche: "fishing_guide",
    shopId: "season_rogue_river_guides",
    slug: "axiom-audit-fishing-guide",
    shopName: "Rogue River Fishing Guides",
    city: "Grants Pass",
    county: "Josephine",
    state: "OR",
    coords: { lat: 42.44, lng: -123.34 },
  },
  {
    niche: "hunting_guide",
    shopId: "season_southern_or_outfitters",
    slug: "axiom-audit-hunting-guide",
    shopName: "Southern OR Elk Outfitters",
    city: "Medford",
    county: "Jackson",
    state: "OR",
    coords: { lat: 42.31, lng: -122.85 },
  },
];

type MatrixRow = {
  date: string;
  niche: CanonicalNiche;
  season: string;
  tileId: string;
  subject: string;
  hook: string;
  pass: boolean;
  detail: string;
};

const future = new Date("2027-01-01T00:00:00.000Z").toISOString();
const allChannelPerms: GatePerm[] = SOCIAL_PUBLISH_TARGETS.map((target) => ({
  target,
  owner_granted: true,
  autopilot_enabled: true,
  credential:
    target === "web_storefront"
      ? undefined
      : { status: "active", hasAccessToken: true, hasRefreshToken: false, expiresAt: future },
}));

function travelNow(travel: TravelDateContext): Date {
  return new Date(`${travel.ymd}T20:00:00.000Z`);
}

function publicHolidaysForTravel(travel: TravelDateContext): Array<{ date: string; localName: string; name: string }> {
  if (travel.ymd === "2026-12-18") {
    return [{ date: "2026-12-25", localName: "Christmas", name: "Christmas Day" }];
  }
  if (travel.ymd === "2026-07-18") {
    return [{ date: "2026-07-04", localName: "Independence Day", name: "Independence Day" }];
  }
  return [];
}

function weatherDaysForTravel(travel: TravelDateContext, niche: CanonicalNiche): AreaWeatherDay[] {
  const month = Number(travel.ymd.slice(5, 7));
  const base = travelNow(travel);
  const freezeTrade = niche === "plumbing" || niche === "hvac" || niche === "electrical";
  return [0, 1, 2].map((offset) => {
    const d = new Date(base.getTime() + offset * 86_400_000);
    const ymd = d.toISOString().slice(0, 10);
    if (travel.activeWindows.includes("winter") && freezeTrade) {
      return { date: ymd, tempMinF: 26, tempMaxF: 38, precipitationIn: 0.12, windGustMph: 22 };
    }
    if (travel.activeWindows.includes("summer")) {
      const heat = niche === "hvac" || niche === "electrical";
      return {
        date: ymd,
        tempMinF: heat ? 68 : 58,
        tempMaxF: heat ? 102 : 88,
        precipitationIn: 0,
        windGustMph: 12,
      };
    }
    if (travel.activeWindows.includes("spring")) {
      return { date: ymd, tempMinF: 42, tempMaxF: 62, precipitationIn: 0.45, windGustMph: 16 };
    }
    if (travel.activeWindows.includes("fall")) {
      return { date: ymd, tempMinF: 38, tempMaxF: 58, precipitationIn: 0.18, windGustMph: 14 };
    }
    return { date: ymd, tempMinF: 40, tempMaxF: 55, precipitationIn: 0.08, windGustMph: month };
  });
}

function buildBrief(tenant: TenantProfile, travel: TravelDateContext): AreaStatusBrief {
  const now = travelNow(travel);
  const demand = normalizeDemandNiche(tenant.niche);
  const weather = buildWeatherBrief({ days: weatherDaysForTravel(travel, tenant.niche) });
  const holidays = buildHolidayBrief({
    now,
    publicHolidays: publicHolidaysForTravel(travel),
    niche: demand,
  });
  const competitors = buildCompetitorBrief({
    city: tenant.city,
    county: tenant.county,
    state: tenant.state,
    niche: demand,
    count: 12,
    avgReviewScore: 4.2,
    withoutOnlineBooking: 9,
  });
  return {
    generatedAt: now.toISOString(),
    city: tenant.city,
    state: tenant.state,
    county: tenant.county,
    niche: demand,
    coords: tenant.coords,
    weather,
    holidays,
    competitors,
    hooks: [weather.headline, holidays.headline].filter(Boolean),
    contractorSummary: `${tenant.city} ${tenant.niche} — ${weather.headline}`,
  };
}

async function runCell(tenant: TenantProfile, travel: TravelDateContext): Promise<MatrixRow> {
  const now = travelNow(travel);
  const timeZone = resolveTenantTimeZone(tenant.state);
  const brief = buildBrief(tenant, travel);
  const sheetId = collageSheetIdForBrief(brief);
  const localDay = localDateYmd(now, timeZone);
  const daySeed = Number(localDay.replace(/-/g, "")) + 1;

  const week = planCollageWeek(brief, { slotCount: 7, now, recentTileIds: [] });
  const withTile = week.filter((s) => s.tileId);
  const slot =
    withTile.find((s) => s.collageCategory === "seasonal") ??
    withTile.find((s) => {
      const t = sheetTileById(s.tileId!)?.tile;
      return t ? tileMatchesTravelDate(tileSeasonProfile(t), travel).ok : false;
    }) ??
    withTile[0];
  const tileId = slot?.tileId ?? "";
  const found = tileId ? sheetTileById(tileId) : undefined;

  const stepA = briefReflectsTravelDate(brief, travel, sheetId);
  const stepB = found
    ? tileMatchesTravelDate(tileSeasonProfile(found.tile), travel)
    : { ok: false, detail: "no tile from planCollageWeek" };

  let stepC = { ok: false, detail: "skipped" };
  let hook = "—";
  if (found && slot) {
    const dry = await buildSheetDryRunPreview(
      {
        shopId: tenant.shopId,
        slug: tenant.slug,
        shopName: tenant.shopName,
        niche: tenant.niche,
        city: tenant.city,
        proofAtom: "",
        recentTileIds: [],
        permissions: allChannelPerms,
      },
      {
        now,
        daySeed,
        preferredSheetId: slot.sheetId ?? sheetId,
        collageCategory: slot.collageCategory,
        forcedTileId: found.tile.id,
        sheetTilesOnly: true,
      },
    );
    const caption = dry.bundle?.copy.caption ?? dry.caption;
    hook = caption.split(/[.!?\n]/)[0]?.trim().slice(0, 72) ?? caption.slice(0, 72);
    stepC = captionLockedToTile(caption, tileSeasonProfile(found.tile), travel);
    if (dry.captionSource !== "tile_headline" && !(dry.still.tile?.id === found.tile.id)) {
      stepC = { ok: false, detail: `caption source ${dry.captionSource} / tile mismatch` };
    }
  }

  const pass = stepA.ok && stepB.ok && stepC.ok;
  const detail = [!stepA.ok ? `A:${stepA.detail}` : null, !stepB.ok ? `B:${stepB.detail}` : null, !stepC.ok ? `C:${stepC.detail}` : null]
    .filter(Boolean)
    .join(" | ");

  return {
    date: travel.ymd,
    niche: tenant.niche,
    season: detectedSeasonLabel(brief, travel),
    tileId: found?.tile.id ?? "—",
    subject: found ? found.tile.defaultHeadline.slice(0, 56) : "—",
    hook,
    pass,
    detail: pass ? "A+B+C locked" : detail || "unknown",
  };
}

function printMatrix(rows: MatrixRow[]): void {
  console.log("\n[Date | Niche | Detected Season/Holiday | Chosen Tile ID & Subject | Caption Hook | PASS/FAIL]");
  console.log("-".repeat(120));
  for (const row of rows) {
    const tileCol = `${row.tileId} — ${row.subject}`;
    console.log(
      `${row.date} | ${row.niche.padEnd(14)} | ${row.season.padEnd(28)} | ${tileCol.padEnd(42)} | ${row.hook.padEnd(40)} | ${row.pass ? "PASS" : "FAIL"}`,
    );
    if (!row.pass) console.log(`    ↳ ${row.detail}`);
  }
}

async function main(): Promise<void> {
  const undocumented = listSeasonalTilesMissingMetadata();
  if (undocumented.length) {
    console.error("Seasonal tiles missing timed metadata:", undocumented.join(", "));
    process.exit(1);
  }

  mkdirSync(OUT_DIR, { recursive: true });
  const rows: MatrixRow[] = [];
  for (const travel of SEASONAL_TRAVEL_DATES) {
    for (const tenant of TENANTS) {
      rows.push(await runCell(tenant, travel));
    }
  }

  printMatrix(rows);
  const failed = rows.filter((r) => !r.pass);
  const md = [
    "# Autopilot seasonal time-travel lock",
    "",
    `Generated: ${new Date().toISOString()}`,
    "",
    `| Date | Niche | Season | Tile | Subject | Hook | Result |`,
    `| --- | --- | --- | --- | --- | --- | --- |`,
    ...rows.map(
      (r) =>
        `| ${r.date} | ${r.niche} | ${r.season.replace(/\|/g, "/")} | ${r.tileId} | ${r.subject.replace(/\|/g, "/")} | ${r.hook.replace(/\|/g, "/")} | ${r.pass ? "PASS" : `FAIL: ${r.detail.replace(/\|/g, "/")}`} |`,
    ),
    "",
    `**${rows.length - failed.length}/${rows.length} cells passed**`,
  ].join("\n");
  writeFileSync(OUT_REPORT, md, "utf8");
  console.log(`\nReport: ${OUT_REPORT}`);
  if (failed.length) {
    console.error(`\n${failed.length} seasonal lock failure(s).`);
    process.exit(1);
  }
  console.log("\nAll seasonal time-travel cells passed.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});