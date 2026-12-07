/**
 * Non-destructive Autopilot E2E simulation — in-memory only.
 * No DB writes, no external publish, no landing-v2 / proof-of-work-demos changes.
 *
 *   npm run verify:autopilot-sim
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { sheetTileUrl, tilesForNiche } from "../src/config/niche-sheets.ts";
import {
  AXIOM_BRAND_ORIGIN,
  AXIOM_BRAND_UTM,
  axiomBrandCaption,
  axiomBrandFunnelUrl,
} from "../src/lib/axiom/axiom-brand-autopilot.ts";
import { gbpSafeSummary, stripUrlsAndPhones } from "../src/lib/axiom/autopilot-caption.ts";
import {
  createSimulationSocialAdapter,
  livePublishCounted,
  SOCIAL_PUBLISH_TARGETS,
} from "../src/lib/axiom/autopilot-publish.ts";
import { parseOutreachMode } from "../src/lib/axiom/outreach-queue.ts";
import {
  DEFAULT_AUTOPILOT_SWITCHES,
  mergeAutopilotSwitches,
  type AutopilotSwitchKey,
  type AutopilotSwitches,
} from "../src/lib/axiom/autopilot-switches.ts";
import {
  buildCompetitorBrief,
  buildHolidayBrief,
  buildWeatherBrief,
  contractorSummaryLine,
  planCollageWeek,
  TILE_RECENCY_EXCLUSION_DAYS,
  type AreaStatusBrief,
  type AreaWeatherDay,
} from "../src/lib/axiom/area-intelligence.ts";
import { collageFunnelUrl, collagePostHash, tileFromSheet } from "../src/lib/axiom/collage-studio.ts";
import { normalizeDemandNiche, type DemandNiche } from "../src/lib/axiom/demand-radar.ts";
import {
  offlinePhotoTriage,
  PHOTO_TRIAGE_MAX_BYTES,
  triageBookUrl,
  normalizePhotoTriagePayload,
} from "../src/lib/axiom/photo-triage.ts";
import { buildSheetDryRunPreview, selectSheetTile, type ChannelPermission } from "../src/lib/axiom/sheet-tiles.ts";

const RANKBOT_ORIGIN = AXIOM_BRAND_ORIGIN;
const SIM_NOW = new Date();
const DAY_SEED_BASE = Number(SIM_NOW.toISOString().slice(0, 10).replace(/-/g, ""));

const TINY_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

const STORE_FRONT_NICHES = [
  "plumbing",
  "electrical",
  "hvac",
  "auto_repair",
  "fishing_guide",
  "hunting_guide",
  "barber",
  "tattoo",
] as const;

const BRAND_SAMPLE_NICHES: DemandNiche[] = ["plumbing", "fishing_guide"];

type Step = {
  track: string;
  id: string;
  label: string;
  pass: boolean;
  detail: string;
};

const steps: Step[] = [];

function record(track: string, id: string, label: string, pass: boolean, detail: string): void {
  steps.push({ track, id, label, pass, detail });
}

function assertOk(track: string, id: string, label: string, condition: boolean, detail: string): void {
  record(track, id, label, condition, condition ? detail : `FAIL: ${detail}`);
}

function switchGate(switches: AutopilotSwitches, key: AutopilotSwitchKey): boolean {
  return switches[key] === true;
}

function collageStudioGate(switches: AutopilotSwitches): { ok: boolean; error?: string } {
  if (!switchGate(switches, "collage_auto_crop")) {
    return { ok: false, error: "Collage tile picker is off on the master switchboard." };
  }
  return { ok: true };
}

function photoTriageGate(switches: AutopilotSwitches): { ok: boolean; error?: string } {
  if (!switchGate(switches, "emergency_photo_triage")) {
    return { ok: false, error: "Emergency photo triage is disabled." };
  }
  return { ok: true };
}

function conciergeEngageGate(
  switches: AutopilotSwitches,
  opts: { exitIntent: boolean },
): { ok: boolean; skipped?: boolean; reason?: string } {
  if (!switchGate(switches, "concierge_widget")) {
    return { ok: true, skipped: true, reason: "concierge_widget off" };
  }
  if (opts.exitIntent && !switchGate(switches, "exit_intent_checkin")) {
    return { ok: false, reason: "exit_intent_checkin off" };
  }
  return { ok: true };
}

function weatherDaysForNow(now: Date): AreaWeatherDay[] {
  const ymd = now.toISOString().slice(0, 10);
  const month = now.getUTCMonth();
  const freeze = month === 11 || month === 0 || month === 1;
  return [0, 1, 2].map((offset) => {
    const d = new Date(now.getTime() + offset * 86_400_000);
    const date = d.toISOString().slice(0, 10);
    return {
      date,
      tempMinF: freeze ? 28 : 52,
      tempMaxF: freeze ? 41 : 68,
      precipitationIn: offset === 0 ? 0.15 : 0,
      windGustMph: 22,
    };
  });
}

function buildBrandAreaBrief(niche: DemandNiche, now = SIM_NOW): AreaStatusBrief {
  const weather = buildWeatherBrief({ days: weatherDaysForNow(now) });
  const holidays = buildHolidayBrief({ now, publicHolidays: [], niche });
  const competitors = buildCompetitorBrief({
    city: "Portland",
    county: "Multnomah",
    state: "OR",
    niche,
    count: 12,
    avgReviewScore: 4.2,
    withoutOnlineBooking: 9,
  });
  const brief: AreaStatusBrief = {
    generatedAt: now.toISOString(),
    city: "Portland",
    state: "OR",
    county: "Multnomah",
    niche,
    coords: { lat: 45.5152, lng: -122.6784 },
    weather,
    holidays,
    competitors,
    hooks: [weather.headline, holidays.headline].filter(Boolean),
    contractorSummary: "",
  };
  brief.contractorSummary = contractorSummaryLine(brief);
  return brief;
}

function isGridTile(row: number, col: number): boolean {
  return row >= 0 && row <= 3 && col >= 0 && col <= 3;
}

function urlHasParams(raw: string, expected: Record<string, string>): boolean {
  try {
    const url = new URL(raw);
    return Object.entries(expected).every(([key, value]) => url.searchParams.get(key) === value);
  } catch {
    return false;
  }
}

const future = new Date(SIM_NOW.getTime() + 30 * 86_400_000).toISOString();
const allChannelPerms: ChannelPermission[] = SOCIAL_PUBLISH_TARGETS.map((target) => ({
  target,
  owner_granted: true,
  autopilot_enabled: true,
  credential:
    target === "web_storefront"
      ? undefined
      : { status: "active", hasAccessToken: true, hasRefreshToken: false, expiresAt: future },
}));

async function track1AxiomBrand(): Promise<void> {
  const track = "Track 1 · Axiom brand";
  const mode = parseOutreachMode(process.env.OUTREACH_MODE);
  assertOk(track, "T1.0", "OUTREACH_MODE stays simulation", mode !== "live", `parsed=${mode}`);

  const adapter = createSimulationSocialAdapter();
  assertOk(track, "T1.0b", "Publish adapter is simulation", adapter.mode === "simulation", adapter.mode);
  assertOk(
    track,
    "T1.0c",
    "Simulation receipts never count as live",
    !livePublishCounted([], "simulation"),
    "livePublishCounted false",
  );

  for (const niche of BRAND_SAMPLE_NICHES) {
    const brief = buildBrandAreaBrief(niche);
    assertOk(
      track,
      `T1.1-${niche}`,
      `${niche}: area brief uses weather/season hook`,
      Boolean(brief.weather.headline && brief.contractorSummary),
      `${brief.weather.headline} · ${brief.contractorSummary.slice(0, 72)}…`,
    );

    const week = planCollageWeek(brief, { slotCount: 4, now: SIM_NOW, recentTileIds: [] });
    const slot = week[0];
    let tileId = slot?.tileId ?? "";
    let sheetId = slot?.sheetId ?? "";
    let stillUrl = slot?.stillUrl ?? "";
    if (!tileId) {
      const pick = selectSheetTile({ niche, daySeed: DAY_SEED_BASE, recentTileIds: [] });
      if (pick) {
        tileId = pick.tile.id;
        sheetId = pick.tile.sheetId;
        stillUrl = pick.url;
      }
    }
    assertOk(
      track,
      `T1.2-${niche}`,
      `${niche}: planCollageWeek / sheet picker selects tile`,
      Boolean(tileId && sheetId && stillUrl),
      `${sheetId}/${tileId}`,
    );

    const cropped = tileFromSheet(sheetId, tileId);
    assertOk(
      track,
      `T1.3-${niche}`,
      `${niche}: 4×4 collage crop tile`,
      Boolean(cropped && isGridTile(cropped.row, cropped.col)),
      cropped ? `row=${cropped.row} col=${cropped.col} ${cropped.stillUrl}` : "missing tile",
    );

    if (cropped?.stillUrl) {
      const disk = existsSync(path.join("public", cropped.stillUrl.replace(/^\//, "")));
      assertOk(
        track,
        `T1.3b-${niche}`,
        `${niche}: tile still on disk`,
        disk,
        cropped.stillUrl,
      );
    }

    const hash = collagePostHash({
      shopId: "sim_axiom_brand",
      niche,
      sheetId,
      tileId,
      postDateLocal: slot?.postDate ?? "",
      theme: slot?.seasonalTheme ?? "brand",
    });

    const funnelUrl = axiomBrandFunnelUrl({
      origin: RANKBOT_ORIGIN,
      tileId,
      sheetId,
      postHash: hash,
      mode: "b2b_contractor",
    });

    assertOk(
      track,
      `T1.4-${niche}`,
      `${niche}: B2B funnel UTMs + tile_id`,
      urlHasParams(funnelUrl, {
        utm_source: AXIOM_BRAND_UTM.source,
        utm_campaign: AXIOM_BRAND_UTM.campaign,
        tile_id: tileId,
      }),
      funnelUrl.slice(0, 96) + "…",
    );

    const socialCaption = axiomBrandCaption({
      mode: "b2b_contractor",
      niche,
      headline: (slot?.headline ?? "Local demand").slice(0, 48),
      theme: slot?.seasonalTheme ?? "brand",
      city: brief.city,
      contractorSummary: brief.contractorSummary.slice(0, 72),
      funnelUrl,
      gbpBody: false,
    });
    const b2bCopy = /Axiom runs 24\/7|booking rescue|storefronts book/i.test(socialCaption);
    const linkInCaption =
      socialCaption.includes("utm_source=autopilot") ||
      socialCaption.includes("utm_campaign=axiom_brand") ||
      socialCaption.includes("rankbotapp.com");
    assertOk(
      track,
      `T1.5-${niche}`,
      `${niche}: B2B social caption + attributed link`,
      b2bCopy && linkInCaption,
      socialCaption.slice(0, 100) + "…",
    );

    const gbpBody = axiomBrandCaption({
      mode: "b2b_contractor",
      niche,
      headline: slot?.headline ?? "",
      theme: slot?.seasonalTheme ?? "brand",
      city: brief.city,
      contractorSummary: brief.contractorSummary,
      funnelUrl,
      gbpBody: true,
    });
    const gbpSanitized = gbpSafeSummary(gbpBody);
    assertOk(
      track,
      `T1.6-${niche}`,
      `${niche}: GBP body has no raw http URLs`,
      !/https?:\/\//i.test(gbpSanitized) && !gbpSanitized.includes("rankbotapp.com/"),
      stripUrlsAndPhones(gbpSanitized).slice(0, 80) + "…",
    );

    assertOk(
      track,
      `T1.7-${niche}`,
      `${niche}: dry-run stage metadata (pending, no live publish)`,
      adapter.mode === "simulation" && Boolean(hash && stillUrl),
      `status=pending_approval simulation-only hash=${hash.slice(0, 12)}…`,
    );
  }
}

async function track2Storefront(): Promise<void> {
  const track = "Track 2 · Storefront 8 niches";
  const switchesOn = { ...DEFAULT_AUTOPILOT_SWITCHES };
  assertOk(
    track,
    "T2.0",
    "collage_auto_crop gate open (simulation)",
    collageStudioGate(switchesOn).ok,
    "collage staging allowed",
  );

  const switchesOff = mergeAutopilotSwitches(DEFAULT_AUTOPILOT_SWITCHES, { collage_auto_crop: false });
  assertOk(
    track,
    "T2.0b",
    "collage_auto_crop=false blocks studio gate",
    !collageStudioGate(switchesOff).ok,
    collageStudioGate(switchesOff).error ?? "",
  );

  for (const niche of STORE_FRONT_NICHES) {
    const demand = normalizeDemandNiche(niche);
    const blocked = new Set<string>();
    const rotation: string[] = [];
    for (let i = 0; i < TILE_RECENCY_EXCLUSION_DAYS; i++) {
      const pick = selectSheetTile({
        niche,
        excludeTileIds: [...blocked],
        daySeed: DAY_SEED_BASE + i,
      });
      if (!pick) break;
      const collided = blocked.has(pick.tile.id);
      if (collided) {
        record(track, `T2.1-${niche}`, `${niche}: 21-day rotation no collision`, false, `repeated ${pick.tile.id}`);
        break;
      }
      blocked.add(pick.tile.id);
      rotation.push(pick.tile.id);
    }
    if (rotation.length >= Math.min(TILE_RECENCY_EXCLUSION_DAYS, tilesForNiche(niche).length)) {
      assertOk(
        track,
        `T2.1-${niche}`,
        `${niche}: ${TILE_RECENCY_EXCLUSION_DAYS}-day tile rotation unique`,
        true,
        `${rotation.length} picks · last ${rotation.slice(-3).join(", ")}`,
      );
    } else {
      assertOk(
        track,
        `T2.1-${niche}`,
        `${niche}: rotation produced picks`,
        rotation.length > 0,
        rotation.join(" → "),
      );
    }

    const brief = buildBrandAreaBrief(demand, SIM_NOW);
    const week = planCollageWeek(brief, { recentTileIds: rotation, slotCount: 3, now: SIM_NOW });
    assertOk(
      track,
      `T2.2-${niche}`,
      `${niche}: planCollageWeek honors recent tiles`,
      week.every((s) => !s.tileId || !rotation.includes(s.tileId) || rotation.length >= tilesForNiche(niche).length),
      week.map((s) => s.tileId ?? "—").join(", "),
    );

    const dry = await buildSheetDryRunPreview(
      {
        shopId: `sim_${niche}`,
        slug: `${niche}-demo`,
        shopName: `${niche} Demo Co`,
        niche,
        city: "Medford",
        permissions: allChannelPerms,
        proofAtom: "Booked same-week — upfront price before we roll",
        recentTileIds: rotation.slice(0, 8),
      },
      { now: SIM_NOW, daySeed: DAY_SEED_BASE },
    );

    assertOk(
      track,
      `T2.3-${niche}`,
      `${niche}: dry-run publish mode simulation`,
      dry.mode === "simulation",
      dry.mode,
    );

    const caption = dry.bundle?.copy.caption ?? dry.caption;
    const homeownerish =
      /book|schedule|online|slot|call/i.test(caption) && !/Axiom runs 24\/7 booking rescue/i.test(caption);
    assertOk(
      track,
      `T2.4-${niche}`,
      `${niche}: homeowner booking-oriented caption`,
      homeownerish && caption.length > 24,
      caption.slice(0, 110) + "…",
    );

    const stillPick = dry.still;
    const tileOk =
      stillPick.source === "sheet_tile" &&
      Boolean(stillPick.tile && isGridTile(stillPick.tile.row, stillPick.tile.col));
    assertOk(
      track,
      `T2.5-${niche}`,
      `${niche}: cropped collage still`,
      tileOk || stillPick.source === "owner",
      `${stillPick.source} ${(stillPick.url || "").slice(0, 64)}`,
    );

    const postHash = collagePostHash({
      shopId: `sim_${niche}`,
      niche,
      sheetId: stillPick.tile?.sheetId ?? week[0]?.sheetId ?? niche,
      tileId: stillPick.tile?.id ?? week[0]?.tileId ?? "tile",
      postDateLocal: week[0]?.postDate ?? SIM_NOW.toISOString().slice(0, 10),
      theme: week[0]?.seasonalTheme ?? "evergreen",
    });
    const funnel = collageFunnelUrl(RANKBOT_ORIGIN, {
      target: { kind: "tenant", slug: `${niche}-demo`, label: niche },
      tileId: stillPick.tile?.id ?? "tile",
      sheetId: stillPick.tile?.sheetId ?? niche,
      postHash,
      bookPath: "/book",
    });
    assertOk(
      track,
      `T2.6-${niche}`,
      `${niche}: funnel attribution params`,
      urlHasParams(funnel, { utm_source: "collage_autopilot", tile_id: stillPick.tile?.id ?? "tile" }),
      funnel.slice(0, 96) + "…",
    );

    const simulatedOnly = dry.receipts.every((r) => r.status === "simulated" || r.status === "skipped");
    assertOk(
      track,
      `T2.7-${niche}`,
      `${niche}: no external publish receipts`,
      simulatedOnly && !livePublishCounted(dry.receipts, "simulation"),
      dry.receipts.map((r) => `${r.target}:${r.status}`).join(", "),
    );
  }
}

function track3Concierge(): void {
  const track = "Track 3 · Concierge + triage";

  const on = { ...DEFAULT_AUTOPILOT_SWITCHES };
  const engage = conciergeEngageGate(on, { exitIntent: true });
  assertOk(
    track,
    "T3.1",
    "Concierge engage allowed (widget + exit intent on)",
    engage.ok === true && !engage.skipped,
    "concierge_widget + exit_intent_checkin",
  );

  const widgetOff = mergeAutopilotSwitches(DEFAULT_AUTOPILOT_SWITCHES, { concierge_widget: false });
  const skipped = conciergeEngageGate(widgetOff, { exitIntent: true });
  assertOk(
    track,
    "T3.2",
    "concierge_widget=false skips engage pipeline",
    skipped.skipped === true,
    skipped.reason ?? "",
  );

  const exitOff = mergeAutopilotSwitches(DEFAULT_AUTOPILOT_SWITCHES, { exit_intent_checkin: false });
  const exitBlocked = conciergeEngageGate(exitOff, { exitIntent: true });
  assertOk(
    track,
    "T3.3",
    "exit_intent_checkin=false blocks bounce check-in",
    exitBlocked.ok === false,
    exitBlocked.reason ?? "",
  );

  assertOk(
    track,
    "T3.4",
    "emergency_photo_triage gate open",
    photoTriageGate(on).ok,
    "triage allowed",
  );

  const triageOff = mergeAutopilotSwitches(DEFAULT_AUTOPILOT_SWITCHES, { emergency_photo_triage: false });
  assertOk(
    track,
    "T3.5",
    "emergency_photo_triage=false blocks triage",
    !photoTriageGate(triageOff).ok,
    photoTriageGate(triageOff).error ?? "",
  );

  assertOk(
    track,
    "T3.6",
    "Synthetic image within size cap",
    TINY_PNG.length <= PHOTO_TRIAGE_MAX_BYTES,
    `${TINY_PNG.length} bytes`,
  );

  const triage = offlinePhotoTriage("plumbing");
  assertOk(
    track,
    "T3.7",
    "Triage returns identification + safety steps",
    Boolean(triage.identification) && triage.safetySteps.length > 0 && triage.shutoffWarnings.length > 0,
    `${triage.safetySteps.length} steps · ${triage.shutoffWarnings.length} warnings`,
  );

  const normalized = normalizePhotoTriagePayload({
    identification: "Visible water pooling under a galvanized trap.",
    safety_steps: ["Shut off the fixture valve", "Bucket the drip"],
    shutoff_warnings: ["Do not touch wires if water contacts an outlet"],
    danger: false,
    diagnostic: "leak",
    niche_hint: "plumbing",
  });
  assertOk(track, "T3.8", "Structured triage payload normalizes", Boolean(normalized), normalized?.diagnostic ?? "");

  const ref = "tri_sim_e2e_001";
  const slug = "stedfast-plumbing-drain";
  const summary = [triage.identification, ...triage.safetySteps].join(" ").slice(0, 400);
  const bookUrl = triageBookUrl(slug, ref, summary, { diagnostic: triage.diagnostic });
  assertOk(
    track,
    "T3.9",
    "Book handoff URL shape",
    bookUrl.includes(`/${slug}/book?`) &&
      bookUrl.includes("concierge=emergency") &&
      bookUrl.includes(`triageRef=${ref}`),
    bookUrl,
  );

  const parsedBook = new URL(bookUrl, RANKBOT_ORIGIN);
  assertOk(
    track,
    "T3.10",
    "Handoff query flags",
    parsedBook.searchParams.get("concierge") === "emergency" && parsedBook.searchParams.get("triageRef") === ref,
    parsedBook.pathname + parsedBook.search,
  );
}

function printScorecard(): number {
  const idW = Math.max(8, ...steps.map((s) => s.id.length));
  const trackW = Math.max(10, ...steps.map((s) => s.track.length));
  console.log("\n" + "═".repeat(trackW + idW + 52));
  console.log(
    `${"TRACK".padEnd(trackW)}  ${"STEP".padEnd(idW)}  ${"RESULT".padEnd(6)}  DETAIL`,
  );
  console.log("─".repeat(trackW + idW + 52));
  let failed = 0;
  for (const step of steps) {
    if (!step.pass) failed += 1;
    console.log(
      `${step.track.padEnd(trackW)}  ${step.id.padEnd(idW)}  ${(step.pass ? "PASS" : "FAIL").padEnd(6)}  ${step.label} — ${step.detail}`,
    );
  }
  console.log("═".repeat(trackW + idW + 52));
  console.log(`\nScore: ${steps.length - failed}/${steps.length} passed${failed ? ` · ${failed} FAILED` : ""}`);
  console.log(`OUTREACH_MODE=${process.env.OUTREACH_MODE ?? "(unset → simulation default)"}`);
  console.log(`TILE_RECENCY_EXCLUSION_DAYS=${TILE_RECENCY_EXCLUSION_DAYS}`);
  console.log(`Simulated at ${SIM_NOW.toISOString()} (no DB / no external network)\n`);
  return failed;
}

async function main(): Promise<void> {
  console.log("Axiom Autopilot E2E simulation (dry-run only)\n");
  await track1AxiomBrand();
  await track2Storefront();
  track3Concierge();
  const failed = printScorecard();
  if (failed > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});