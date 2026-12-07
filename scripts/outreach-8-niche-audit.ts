/**
 * Dry-run audit: 8 outreach niches — hero routing, preview URLs, collage rotation, Autopilot simulation.
 * Does not touch landing-v2 or proof-of-work-demos. No network / DB.
 *
 *   npx tsx scripts/outreach-8-niche-audit.ts
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { sheetTileUrl, sheetsForNiche, tilesForNiche } from "../src/config/niche-sheets.ts";
import { landingPreviewPath, landingPreviewUrl } from "../src/lib/axiom/landing-preview.ts";
import { tenantPreviewUrl } from "../src/lib/axiom/preview-link.ts";
import {
  classifyLeadHeroRoute,
  leadHasWebImages,
} from "../src/lib/axiom/lead-hero-routing.ts";
import { nicheDefaultHeroConfig } from "../src/lib/axiom/niche-default-heroes.ts";
import {
  TILE_RECENCY_EXCLUSION_DAYS,
  planCollageWeek,
  type AreaStatusBrief,
} from "../src/lib/axiom/area-intelligence.ts";
import { selectSheetTile, buildSheetDryRunPreview, type ChannelPermission } from "../src/lib/axiom/sheet-tiles.ts";
import { SOCIAL_PUBLISH_TARGETS } from "../src/lib/axiom/autopilot-publish.ts";
import { gbpSafeSummary } from "../src/lib/axiom/autopilot-caption.ts";
import { normalizeDemandNiche, type DemandNiche } from "../src/lib/axiom/demand-radar.ts";

const ORIGIN = "https://axiom.example";
const SAMPLE = {
  leadSlug: "audit-demo-slug",
  businessName: "Audit Demo Co",
  phone: "(541) 555-0142",
  city: "Medford",
  trade: "",
};

const NICHES: Array<{
  id: string;
  tradeInput: string;
  nicheQuery: string;
  autopilotNiche: string;
  unlockCta: string;
  overlay: string;
  outreachLiveUnlock: boolean;
  pagePassesPhone: boolean;
}> = [
  {
    id: "plumbing",
    tradeInput: "plumbing",
    nicheQuery: "(carousel /?trade=plumbing, not /t?niche=)",
    autopilotNiche: "plumbing",
    unlockCta: "Unlock for $1 (HeroLoop / header when locked)",
    overlay: "HeroLoop billboard + van callout",
    outreachLiveUnlock: false,
    pagePassesPhone: true,
  },
  {
    id: "electrical",
    tradeInput: "electrical",
    nicheQuery: "electrical",
    autopilotNiche: "electrical",
    unlockCta: "$1 14-Day Trial (TradeOutreachUnlockStrip)",
    overlay: "Switchgear nameplate",
    outreachLiveUnlock: true,
    pagePassesPhone: true,
  },
  {
    id: "hvac",
    tradeInput: "hvac",
    nicheQuery: "hvac",
    autopilotNiche: "hvac",
    unlockCta: "$1 14-Day Trial",
    overlay: "Fascia billboard + sprinter van panel",
    outreachLiveUnlock: true,
    pagePassesPhone: true,
  },
  {
    id: "auto_repair",
    tradeInput: "auto_repair",
    nicheQuery: "auto_repair",
    autopilotNiche: "auto_repair",
    unlockCta: "$1 14-Day Trial",
    overlay: "Brick shop sign",
    outreachLiveUnlock: true,
    pagePassesPhone: true,
  },
  {
    id: "fishing_guide",
    tradeInput: "fishing_guide",
    nicheQuery: "fishing_guide",
    autopilotNiche: "fishing_guide",
    unlockCta: "$1 14-Day Trial / First Booked Trip",
    overlay: "Drift-boat hull upper-right",
    outreachLiveUnlock: true,
    pagePassesPhone: true,
  },
  {
    id: "hunting_guide",
    tradeInput: "hunting_guide",
    nicheQuery: "hunting_guide",
    autopilotNiche: "hunting_guide",
    unlockCta: "$1 14-Day Trial / First Booked Hunt",
    overlay: "Canopy crest upper-left",
    outreachLiveUnlock: true,
    pagePassesPhone: true,
  },
  {
    id: "barber",
    tradeInput: "barber",
    nicheQuery: "barber",
    autopilotNiche: "barber",
    unlockCta: "$1 14-Day Trial / First Booked Cut",
    overlay: "Clipper plaque rotate(55deg)",
    outreachLiveUnlock: true,
    pagePassesPhone: true,
  },
  {
    id: "tattoo",
    tradeInput: "tattoo",
    nicheQuery: "tattoo",
    autopilotNiche: "tattoo",
    unlockCta: "$1 14-Day Trial / First Booked Session",
    overlay: "Glass plaque lower-left",
    outreachLiveUnlock: true,
    pagePassesPhone: true,
  },
];

function publicExists(urlPath: string): boolean {
  const rel = urlPath.replace(/^\//, "");
  return existsSync(path.join("public", rel));
}

function minimalBrief(trade: string): AreaStatusBrief {
  const niche = normalizeDemandNiche(trade) as DemandNiche;
  const generatedAt = new Date("2026-12-04T18:00:00.000Z").toISOString();
  return {
    niche,
    state: "OR",
    city: "Medford",
    county: "Jackson",
    generatedAt,
    coords: { lat: 42.3265, lng: -122.8756 },
    weather: {
      days: [],
      freezeRiskDays: [],
      heatSpikeDays: [],
      heavyPrecipDays: [],
      highWindDays: [],
      headline: "Mild week",
      summary: "Dry-run audit weather",
    },
    holidays: { withinDays: 14, items: [], tradeMilestones: [], headline: "", summary: "" },
    competitors: {
      city: "Medford",
      county: "Jackson",
      state: "OR",
      niche,
      count: 0,
      avgReviewScore: null,
      withoutOnlineBooking: 0,
      gaps: [],
      headline: "",
      summary: "",
    },
    contractorSummary: "Dry-run",
    hooks: ["local dispatch"],
  };
}

const future = new Date(Date.now() + 30 * 86_400_000).toISOString();
const allChannelPerms: ChannelPermission[] = SOCIAL_PUBLISH_TARGETS.map((target) => ({
  target,
  owner_granted: true,
  autopilot_enabled: true,
  credential:
    target === "web_storefront"
      ? undefined
      : { status: "active", hasAccessToken: true, hasRefreshToken: false, expiresAt: future },
}));

async function main() {
  console.log(`OUTREACH_MODE=${process.env.OUTREACH_MODE ?? "(unset → simulation default)"}`);
  console.log(`TILE_RECENCY_EXCLUSION_DAYS=${TILE_RECENCY_EXCLUSION_DAYS}\n`);

  const gaps: string[] = [];

  for (const n of NICHES) {
    const cfg = nicheDefaultHeroConfig(n.tradeInput);
    const stockRow = classifyLeadHeroRoute({
      tradeType: n.tradeInput,
      heroImageUrl: cfg.posterUrl,
      datasetImages: null,
    });
    const previewPath = landingPreviewPath({ ...SAMPLE, trade: n.tradeInput });
    const previewFull = landingPreviewUrl(ORIGIN, { ...SAMPLE, trade: n.tradeInput });
    const tenantUrl = tenantPreviewUrl(ORIGIN, {
      businessName: SAMPLE.businessName,
      tradeType: n.tradeInput,
      leadSlug: SAMPLE.leadSlug,
      phone: SAMPLE.phone,
      city: SAMPLE.city,
      county: "Jackson",
    });

    const posterOk = publicExists(cfg.posterUrl);
    const loopOk = publicExists(cfg.videoUrl);
    if (!posterOk) gaps.push(`${n.id}: missing poster ${cfg.posterUrl}`);
    if (!loopOk) gaps.push(`${n.id}: missing loop ${cfg.videoUrl}`);

    const sheets = sheetsForNiche(n.autopilotNiche);
    const tileCount = tilesForNiche(n.autopilotNiche).length;
    if (!sheets.length) gaps.push(`${n.id}: no collage sheets registered`);

    const blocked = new Set<string>();
    const rotation: string[] = [];
    for (let i = 0; i < 7; i++) {
      const pick = selectSheetTile({
        niche: n.autopilotNiche,
        excludeTileIds: [...blocked],
        daySeed: 202_612_04 + i,
      });
      if (!pick) break;
      if (blocked.has(pick.tile.id)) gaps.push(`${n.id}: 21-day dedup failed — repeated ${pick.tile.id}`);
      blocked.add(pick.tile.id);
      rotation.push(`${pick.tile.id} (${pick.tile.sheetId})`);
    }

    const week = planCollageWeek(minimalBrief(n.tradeInput), { recentTileIds: [...blocked], slotCount: 3 });

    const dry = await buildSheetDryRunPreview(
      {
        shopId: `sim_${n.id}`,
        slug: SAMPLE.leadSlug,
        shopName: SAMPLE.businessName,
        niche: n.autopilotNiche,
        city: SAMPLE.city,
        permissions: allChannelPerms,
        proofAtom: "Same-week service call with upfront pricing",
        recentTileIds: [],
      },
      { now: new Date("2026-12-04T18:00:00.000Z"), daySeed: 42 },
    );

    const bookInCaption = dry.bundle?.copy.caption.includes("/book") ?? false;
    const claimUrl = dry.bundle?.copy.claimUrl ?? "";
    const gbp = dry.bundle ? gbpSafeSummary(dry.bundle.copy.caption) : "";

    const pathHasBiz =
      previewPath.includes("biz=") || previewPath.includes("b=") || previewPath.includes(encodeURIComponent(SAMPLE.businessName));
    const pathHasPhone = previewPath.includes("phone=") || previewPath.includes("555");
    if (n.id !== "plumbing" && !previewPath.startsWith("/t/")) {
      gaps.push(`${n.id}: preview path expected /t/… got ${previewPath}`);
    }
    if (!pathHasBiz) gaps.push(`${n.id}: preview missing business param`);
    if (!pathHasPhone) gaps.push(`${n.id}: preview missing phone param`);

    const stockProtected = !leadHasWebImages({ tradeType: n.tradeInput, heroImageUrl: cfg.posterUrl, datasetImages: [] });
    if (!stockProtected) gaps.push(`${n.id}: default poster not classified as Axiom stock`);

    console.log("─".repeat(72));
    console.log(`NICHE: ${n.id}`);
    console.log(`  Hero poster: ${cfg.posterUrl}  [disk: ${posterOk ? "yes" : "NO"}]`);
    console.log(`  Hero loop:   ${cfg.videoUrl}  [disk: ${loopOk ? "yes" : "NO"}]`);
    console.log(`  Route Path A: ${stockRow.path} · stock prefix ok: ${stockProtected}`);
    console.log(`  Preview URL: ${previewFull}`);
    console.log(`  tenantPreviewUrl: ${tenantUrl ?? "(null)"}`);
    console.log(`  Overlay: ${n.overlay} · Unlock: ${n.unlockCta}`);
    console.log(`  /t live: phone in query→hero=${n.pagePassesPhone ? "yes" : "GAP"} · inline unlock=${n.outreachLiveUnlock ? "yes" : "renderer only"}`);
    console.log(`  Collage: ${sheets.map((s) => s.id).join(", ") || "none"} (${tileCount} tiles)`);
    console.log(`  7-day tile picks (excludeTileIds grow): ${rotation.join(" → ")}`);
    console.log(`  planCollageWeek: ${week.map((s) => s.tileId ?? "—").join(", ")} (sheet ${week[0]?.sheetId ?? "—"})`);
    console.log(`  Dry-run Autopilot: mode=${dry.mode} still=${dry.still.source} ${dry.still.url.slice(0, 64)}`);
    console.log(`  Caption book funnel: ${bookInCaption} · claim ${claimUrl}`);
    console.log(`  Caption: ${(dry.caption || "(empty)").slice(0, 120)}…`);
    console.log(`  GBP-safe summary len: ${gbp.length} · receipts: ${dry.receipts.filter((r) => r.status === "simulated").length} simulated`);
    console.log(`  Channel gate allowed: ${dry.gate.allowed.join(", ")}`);
  }

  console.log("\n" + "═".repeat(72));
  if (gaps.length) {
    console.log("GAPS / FIX BEFORE LIVE:");
    for (const g of gaps) console.log(`  • ${g}`);
    process.exitCode = 1;
  } else {
    console.log("No wiring gaps detected by this script (media on disk may still be missing).");
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});