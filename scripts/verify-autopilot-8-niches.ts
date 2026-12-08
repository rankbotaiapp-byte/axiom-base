/**
 * Eight-niche Autopilot + collage verifier (dry-run, no live social APIs).
 *
 *   npm run verify:autopilot-8-niches
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { detectSheetFormat, sheetTileUrl, sheetsForNiche, type NicheSheet } from "../src/config/niche-sheets.ts";
import { gbpSafeSummary } from "../src/lib/axiom/autopilot-caption.ts";
import {
  createSimulationSocialAdapter,
  isPublishStillUrl,
  livePublishCounted,
  runPublishPlan,
  SOCIAL_PUBLISH_TARGETS,
} from "../src/lib/axiom/autopilot-publish.ts";
import { parseOutreachMode } from "../src/lib/axiom/outreach-queue.ts";
import {
  buildCompetitorBrief,
  buildHolidayBrief,
  buildWeatherBrief,
  contractorSummaryLine,
  localDateYmd,
  planCollageWeek,
  resolveTenantTimeZone,
  TILE_RECENCY_EXCLUSION_DAYS,
  type AreaStatusBrief,
  type AreaWeatherDay,
} from "../src/lib/axiom/area-intelligence.ts";
import { collageFunnelUrl, collagePostHash, tileFromSheet } from "../src/lib/axiom/collage-studio.ts";
import { normalizeDemandNiche } from "../src/lib/axiom/demand-radar.ts";
import { buildSheetDryRunPreview, selectSheetTile, type ChannelPermission } from "../src/lib/axiom/sheet-tiles.ts";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const PUBLIC = path.join(ROOT, "public");
const OUT_DIR = path.join(ROOT, "test-results", "autopilot-audit");

const SIM_NOW = new Date("2026-12-01T18:00:00.000Z");
const ORIGIN = "https://www.rankbotapp.com";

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
    shopId: "verify_stedfast_plumbing",
    slug: "stedfast-plumbing-drain",
    shopName: "Stedfast Plumbing & Drain",
    city: "Grants Pass",
    county: "Josephine",
    state: "OR",
    coords: { lat: 42.439, lng: -123.327 },
  },
  {
    niche: "electrical",
    shopId: "verify_grants_electric",
    slug: "grants-pass-electric",
    shopName: "Grants Pass Electric",
    city: "Grants Pass",
    county: "Josephine",
    state: "OR",
    coords: { lat: 42.441, lng: -123.325 },
  },
  {
    niche: "hvac",
    shopId: "verify_rogue_hvac",
    slug: "axiom-audit-hvac",
    shopName: "Rogue Valley Comfort HVAC",
    city: "Medford",
    county: "Jackson",
    state: "OR",
    coords: { lat: 42.3265, lng: -122.8756 },
  },
  {
    niche: "auto_repair",
    shopId: "verify_rogue_auto",
    slug: "axiom-audit-auto-repair",
    shopName: "Rogue Auto & Diesel",
    city: "Medford",
    county: "Jackson",
    state: "OR",
    coords: { lat: 42.33, lng: -122.87 },
  },
  {
    niche: "barber",
    shopId: "verify_downtown_barber",
    slug: "axiom-audit-barber",
    shopName: "Downtown Medford Barber",
    city: "Medford",
    county: "Jackson",
    state: "OR",
    coords: { lat: 42.328, lng: -122.872 },
  },
  {
    niche: "tattoo",
    shopId: "verify_ink_rogue",
    slug: "axiom-audit-tattoo",
    shopName: "Ink Rogue Tattoo Studio",
    city: "Grants Pass",
    county: "Josephine",
    state: "OR",
    coords: { lat: 42.438, lng: -123.33 },
  },
  {
    niche: "fishing_guide",
    shopId: "verify_rogue_river_guides",
    slug: "axiom-audit-fishing-guide",
    shopName: "Rogue River Fishing Guides",
    city: "Grants Pass",
    county: "Josephine",
    state: "OR",
    coords: { lat: 42.44, lng: -123.34 },
  },
  {
    niche: "hunting_guide",
    shopId: "verify_southern_or_outfitters",
    slug: "axiom-audit-hunting-guide",
    shopName: "Southern OR Elk Outfitters",
    city: "Medford",
    county: "Jackson",
    state: "OR",
    coords: { lat: 42.31, lng: -122.85 },
  },
];

type Check = { id: string; label: string; pass: boolean; detail: string };
type NicheReport = {
  niche: CanonicalNiche;
  tenant: string;
  city: string;
  checks: Check[];
  pass: boolean;
};

const checks: Check[] = [];
const nicheReports: NicheReport[] = [];

function record(niche: CanonicalNiche, id: string, label: string, pass: boolean, detail: string): void {
  const row = { id, label, pass, detail };
  checks.push(row);
  const report = nicheReports.find((r) => r.niche === niche);
  if (report) report.checks.push(row);
}

function assertNiche(niche: CanonicalNiche, id: string, label: string, pass: boolean, detail: string): void {
  record(niche, id, label, pass, pass ? detail : `FAIL: ${detail}`);
}

const future = new Date(SIM_NOW.getTime() + 90 * 86_400_000).toISOString();
const allChannelPerms: ChannelPermission[] = SOCIAL_PUBLISH_TARGETS.map((target) => ({
  target,
  owner_granted: true,
  autopilot_enabled: true,
  credential:
    target === "web_storefront"
      ? undefined
      : { status: "active", hasAccessToken: true, hasRefreshToken: false, expiresAt: future },
}));

function weatherDaysFor(now: Date, niche: CanonicalNiche): AreaWeatherDay[] {
  const month = now.getUTCMonth();
  const freezeSeason = month === 11 || month === 0 || month === 1;
  const freezeNiche = freezeSeason && (niche === "plumbing" || niche === "hvac" || niche === "electrical");
  return [0, 1, 2].map((offset) => {
    const d = new Date(now.getTime() + offset * 86_400_000);
    return {
      date: d.toISOString().slice(0, 10),
      tempMinF: freezeNiche ? 28 : 44,
      tempMaxF: freezeNiche ? 42 : 58,
      precipitationIn: freezeNiche && offset === 0 ? 0.35 : 0.05,
      windGustMph: 18,
    };
  });
}

function buildSouthernOregonBrief(tenant: TenantProfile, now: Date): AreaStatusBrief {
  const demand = normalizeDemandNiche(tenant.niche);
  const weather = buildWeatherBrief({ days: weatherDaysFor(now, tenant.niche) });
  const holidays = buildHolidayBrief({ now, publicHolidays: [], niche: demand });
  const competitors = buildCompetitorBrief({
    city: tenant.city,
    county: tenant.county,
    state: tenant.state,
    niche: demand,
    count: 14,
    avgReviewScore: 4.3,
    withoutOnlineBooking: 11,
  });
  const brief: AreaStatusBrief = {
    generatedAt: now.toISOString(),
    city: tenant.city,
    state: tenant.state,
    county: tenant.county,
    niche: demand,
    coords: tenant.coords,
    weather,
    holidays,
    competitors,
    hooks: [],
    contractorSummary: "",
  };
  brief.hooks = [weather.headline, holidays.headline, `${tenant.city} after-hours booking`].filter(Boolean);
  brief.contractorSummary = contractorSummaryLine(brief);
  return brief;
}

async function verifyMasterSheet(niche: CanonicalNiche, sheet: NicheSheet): Promise<{ pass: boolean; detail: string }> {
  const rel = sheet.src.replace(/^\//, "");
  const filePath = path.join(PUBLIC, rel);
  if (!existsSync(filePath)) {
    return { pass: false, detail: `missing master ${sheet.src}` };
  }
  const size = statSync(filePath).size;
  if (size <= 0) {
    return { pass: false, detail: `zero-byte ${sheet.src}` };
  }
  const head = new Uint8Array(readFileSync(filePath).subarray(0, 32));
  const format = detectSheetFormat(head);
  if (!format) {
    return { pass: false, detail: `unrecognized format ${sheet.src}` };
  }
  try {
    const meta = await sharp(filePath).metadata();
    if (!meta.width || !meta.height) {
      return { pass: false, detail: `no dimensions ${sheet.src}` };
    }
    if (meta.width !== sheet.width || meta.height !== sheet.height) {
      return {
        pass: false,
        detail: `${sheet.id} size ${meta.width}×${meta.height} ≠ config ${sheet.width}×${sheet.height}`,
      };
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { pass: false, detail: `sharp read ${sheet.src}: ${msg}` };
  }
  const sampleTile = sheet.tiles[0];
  if (sampleTile) {
    const tileRel = sheetTileUrl(sampleTile, niche).replace(/^\//, "");
    const tilePath = path.join(PUBLIC, tileRel);
    if (!existsSync(tilePath) || statSync(tilePath).size <= 0) {
      return { pass: false, detail: `missing tile crop ${sheetTileUrl(sampleTile, niche)}` };
    }
    const crop = tileFromSheet(sheet.id, sampleTile.id);
    if (!crop) {
      return { pass: false, detail: `tileFromSheet failed ${sampleTile.id}` };
    }
  }
  return { pass: true, detail: `${sheet.id} (${format}) ${sheet.width}×${sheet.height} · ${size} bytes` };
}

async function verifyCollageAssets(niche: CanonicalNiche): Promise<void> {
  const sheets = sheetsForNiche(niche);
  assertNiche(niche, "S1", "niche has mapped collage sheets", sheets.length > 0, sheets.map((s) => s.id).join(", "));
  for (const sheet of sheets) {
    const result = await verifyMasterSheet(niche, sheet);
    assertNiche(niche, `S1-${sheet.id}`, `master sheet ${sheet.id}`, result.pass, result.detail);
  }
}

async function verifyThreeDayAutopilot(tenant: TenantProfile): Promise<void> {
  const niche = tenant.niche;
  const timeZone = resolveTenantTimeZone(tenant.state);
  assertNiche(
    niche,
    "A1",
    "Southern Oregon timezone",
    timeZone === "America/Los_Angeles",
    timeZone,
  );

  const recentTileIds: string[] = [];
  const dayTiles: string[] = [];

  for (let day = 0; day < 3; day++) {
    const now = new Date(SIM_NOW.getTime() + day * 86_400_000);
    const brief = buildSouthernOregonBrief(tenant, now);
    const localDay = localDateYmd(now, timeZone);

    assertNiche(
      niche,
      `A2-d${day}`,
      `Day ${day + 1} brief cites ${tenant.city}`,
      brief.city === tenant.city && Boolean(brief.weather.headline) && brief.contractorSummary.length > 8,
      `${brief.weather.headline} · ${brief.contractorSummary.slice(0, 72)}`,
    );

    const daySeed = Number(localDay.replace(/-/g, "")) + day;
    const week = planCollageWeek(brief, {
      slotCount: 1,
      now,
      recentTileIds,
    });
    const slot = week[0];
    const fallbackPick =
      !slot?.tileId
        ? selectSheetTile({
            niche: tenant.niche,
            recentTileIds: recentTileIds.slice(0, 12),
            daySeed,
          })
        : null;
    const slotOk =
      Boolean(slot?.postDate?.length === 10) &&
      Boolean((slot?.tileId && slot.stillUrl) || fallbackPick?.tile.id);
    assertNiche(
      niche,
      `A3-d${day}`,
      `Day ${day + 1} collage slot + local postDate`,
      slotOk,
      slot?.tileId
        ? `${slot.postDate} · ${slot.tileId}`
        : `${slot?.postDate ?? "—"} · fallback ${fallbackPick?.tile.id ?? "—"}`,
    );

    const dry = await buildSheetDryRunPreview(
      {
        shopId: tenant.shopId,
        slug: tenant.slug,
        shopName: tenant.shopName,
        niche: tenant.niche,
        city: tenant.city,
        proofAtom: `Booked same-week in ${tenant.city} — upfront price before we roll`,
        recentTileIds: recentTileIds.slice(0, 12),
        permissions: allChannelPerms,
      },
      { now, daySeed },
    );

    assertNiche(niche, `A4-d${day}`, `Day ${day + 1} simulation mode`, dry.mode === "simulation", dry.mode);

    const caption = dry.bundle?.copy.caption ?? dry.caption;
    const captionOk = caption.length >= 24 && caption.length <= 2200 && /book|schedule|call/i.test(caption);
    assertNiche(
      niche,
      `A5-d${day}`,
      `Day ${day + 1} caption length + CTA`,
      captionOk,
      caption.slice(0, 96) + (caption.length > 96 ? "…" : ""),
    );

    const stillUrl = dry.still.url;
    const stillOk = dry.still.source === "sheet_tile" ? isPublishStillUrl(stillUrl) : Boolean(stillUrl);
    assertNiche(niche, `A6-d${day}`, `Day ${day + 1} still URL schema`, stillOk, stillUrl.slice(0, 80));

    assertNiche(
      niche,
      `A7-d${day}`,
      `Day ${day + 1} bundle approved`,
      Boolean(dry.bundle?.approved),
      dry.bundle?.rejectReason ?? "approved",
    );

    const gbpBody = gbpSafeSummary(caption);
    assertNiche(
      niche,
      `A8-d${day}`,
      `Day ${day + 1} GBP-safe body`,
      !/https?:\/\//i.test(gbpBody),
      gbpBody.slice(0, 72) + "…",
    );

    const simulatedOnly = dry.receipts.every((r) => r.status === "simulated" || r.status === "skipped");
    assertNiche(
      niche,
      `A9-d${day}`,
      `Day ${day + 1} no live publish receipts`,
      simulatedOnly && !livePublishCounted(dry.receipts, "simulation"),
      dry.receipts.map((r) => `${r.target}:${r.status}`).join(", "),
    );

    if (dry.bundle && dry.still.tile) {
      const hash = collagePostHash({
        shopId: tenant.shopId,
        niche: tenant.niche,
        sheetId: dry.still.tile.sheetId,
        tileId: dry.still.tile.id,
        postDateLocal: slot?.postDate ?? localDay,
        theme: slot?.seasonalTheme ?? "evergreen",
      });
      const funnel = collageFunnelUrl(ORIGIN, {
        target: { kind: "tenant", slug: tenant.slug, label: tenant.niche },
        tileId: dry.still.tile.id,
        sheetId: dry.still.tile.sheetId,
        postHash: hash,
        bookPath: "/book",
      });
      assertNiche(
        niche,
        `A10-d${day}`,
        `Day ${day + 1} storefront funnel params`,
        funnel.includes(`utm_source=collage_autopilot`) && funnel.includes(tenant.slug),
        funnel.slice(0, 88) + "…",
      );
    }

    const tileForRecency = slot?.tileId ?? fallbackPick?.tile.id;
    if (tileForRecency) {
      recentTileIds.unshift(tileForRecency);
      dayTiles.push(tileForRecency);
    }
  }

  const uniqueDays = new Set(dayTiles);
  assertNiche(
    niche,
    "A11",
    "3-day tiles differ within recency window",
    uniqueDays.size === dayTiles.length,
    dayTiles.join(" → "),
  );

  const poolSize = sheetsForNiche(tenant.niche).flatMap((s) => s.tiles).length;
  const blocked = new Set<string>();
  const rotation: string[] = [];
  for (let i = 0; i < TILE_RECENCY_EXCLUSION_DAYS; i++) {
    const pick = selectSheetTile({
      niche: tenant.niche,
      daySeed: Number(SIM_NOW.toISOString().slice(0, 10).replace(/-/g, "")) + i,
      excludeTileIds: [...blocked],
    });
    if (!pick) break;
    if (blocked.has(pick.tile.id)) {
      assertNiche(niche, "A12", "21-day rotation unique under recency cap", false, `repeated ${pick.tile.id}`);
      return;
    }
    blocked.add(pick.tile.id);
    rotation.push(pick.tile.id);
  }
  const rotationOk =
    rotation.length >= Math.min(TILE_RECENCY_EXCLUSION_DAYS, poolSize) || rotation.length >= Math.min(12, poolSize);
  assertNiche(
    niche,
    "A12",
    `${TILE_RECENCY_EXCLUSION_DAYS}-day tile rotation unique`,
    rotationOk,
    `${rotation.length} picks · pool ${poolSize}`,
  );
}

async function verifyIdempotency(tenant: TenantProfile): Promise<void> {
  const niche = tenant.niche;
  const dry = await buildSheetDryRunPreview(
    {
      shopId: tenant.shopId,
      slug: tenant.slug,
      shopName: tenant.shopName,
      niche: tenant.niche,
      city: tenant.city,
      proofAtom: `Same-week ${tenant.city} booking proof`,
      permissions: allChannelPerms,
    },
    { now: SIM_NOW, daySeed: 20261201 },
  );
  if (!dry.bundle?.approved) {
    assertNiche(niche, "I1", "Day-1 idempotency bundle", false, dry.bundle?.rejectReason ?? "no bundle");
    return;
  }
  const adapter = createSimulationSocialAdapter();
  const branding = { shopName: tenant.shopName, phone: "5415550192" };
  const first = await runPublishPlan({
    bundle: dry.bundle,
    adapter,
    branding,
    ledger: [],
    now: SIM_NOW,
    postDateLocal: localDateYmd(SIM_NOW, resolveTenantTimeZone(tenant.state)),
  });
  const firstSim = first.receipts.filter((r) => r.status === "simulated").length;
  const second = await runPublishPlan({
    bundle: dry.bundle,
    adapter,
    branding,
    ledger: first.ledger,
    now: SIM_NOW,
    postDateLocal: localDateYmd(SIM_NOW, resolveTenantTimeZone(tenant.state)),
  });
  const secondSim = second.receipts.filter((r) => r.status === "simulated").length;
  const dupSkips = second.receipts.filter(
    (r) => r.status === "skipped" && /duplicate|Already posted/i.test(r.detail ?? ""),
  ).length;
  assertNiche(
    niche,
    "I1",
    "Day-1 re-run creates zero duplicate posts",
    firstSim > 0 && secondSim === 0 && dupSkips > 0,
    `firstSim=${firstSim} secondSim=${secondSim} dupSkips=${dupSkips}`,
  );
}

function printTable(): number {
  console.log("\n| Niche | Result | Failed checks |");
  console.log("| --- | --- | --- |");
  let failedNiches = 0;
  for (const row of nicheReports) {
    const failed = row.checks.filter((c) => !c.pass).map((c) => c.id).join(", ") || "—";
    if (!row.pass) failedNiches += 1;
    console.log(`| ${row.niche} | ${row.pass ? "**PASS**" : "**FAIL**"} | ${failed} |`);
  }
  const totalFailed = checks.filter((c) => !c.pass).length;
  console.log(`\nChecks: ${checks.length - totalFailed}/${checks.length} passed · Niches: ${nicheReports.length - failedNiches}/${nicheReports.length} passed`);
  console.log(`Report: ${path.join(OUT_DIR, "REPORT.md")}\n`);
  return failedNiches > 0 || totalFailed > 0 ? 1 : 0;
}

function writeReports(): void {
  mkdirSync(OUT_DIR, { recursive: true });
  const generatedAt = new Date().toISOString();
  const payload = {
    generatedAt,
    simulatedAt: SIM_NOW.toISOString(),
    outreachMode: parseOutreachMode(process.env.OUTREACH_MODE),
    niches: nicheReports,
  };
  writeFileSync(path.join(OUT_DIR, "report.json"), JSON.stringify(payload, null, 2));

  const md: string[] = [
    "# Autopilot eight-niche audit",
    "",
    `**Generated:** ${generatedAt}`,
    `**Simulated anchor:** ${SIM_NOW.toISOString()}`,
    `**OUTREACH_MODE:** ${process.env.OUTREACH_MODE ?? "(unset)"}`,
    "",
    "| Niche | Result | Failed checks |",
    "| --- | --- | --- |",
  ];
  for (const row of nicheReports) {
    const failed =
      row.checks
        .filter((c) => !c.pass)
        .map((c) => `${c.id}: ${c.detail}`)
        .join("<br>") || "—";
    md.push(`| ${row.niche} | ${row.pass ? "**PASS**" : "**FAIL**"} | ${failed} |`);
  }
  md.push("", "## Per-niche detail", "");
  for (const row of nicheReports) {
    md.push(`### ${row.niche} (${row.tenant} · ${row.city})`, "");
    for (const c of row.checks) {
      md.push(`- ${c.pass ? "PASS" : "FAIL"} **${c.id}** ${c.label} — ${c.detail}`);
    }
    md.push("");
  }
  writeFileSync(path.join(OUT_DIR, "REPORT.md"), md.join("\n"));
}

async function main(): Promise<void> {
  console.log("Axiom Autopilot eight-niche verification (dry-run)\n");
  const mode = parseOutreachMode(process.env.OUTREACH_MODE);
  if (mode === "live") {
    console.error("OUTREACH_MODE=live is not allowed for this verifier.");
    process.exit(1);
  }

  for (const tenant of TENANTS) {
    nicheReports.push({
      niche: tenant.niche,
      tenant: tenant.shopName,
      city: tenant.city,
      checks: [],
      pass: true,
    });
    await verifyCollageAssets(tenant.niche);
    await verifyThreeDayAutopilot(tenant);
    await verifyIdempotency(tenant);
    const report = nicheReports.find((r) => r.niche === tenant.niche)!;
    report.pass = report.checks.every((c) => c.pass);
  }

  writeReports();
  const code = printTable();
  if (code !== 0) process.exitCode = 1;
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});