/**
 * Simulation-only dry run for the Stedfast + Grants Pass Electric outreach batch.
 * Never calls Twilio/Resend. Honors OUTREACH_MODE=simulation.
 *
 *   npx tsx scripts/simulate-two-shop-outreach.ts
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  areaBriefToDemandSignals,
  buildCompetitorBrief,
  buildHolidayBrief,
  buildWeatherBrief,
  type AreaWeatherDay,
} from "../src/lib/axiom/area-intelligence.ts";
import { parseDeskSeedCompanyVideosCsv } from "../src/lib/axiom/desk-seed-company-videos.ts";
import { mintApprovalToken } from "../src/lib/axiom/demand-radar-crypto.server.ts";
import { stageWeeklyPosts, type DemandSignal } from "../src/lib/axiom/demand-radar.ts";
import { applyClaimUrl, outreachPresentationForVisualMode } from "../src/lib/axiom/outreach-desk.ts";
import { founderOfferPitchUrl } from "../src/lib/stripe/commercial.ts";
import { outreachDestination } from "../src/lib/axiom/preview-link.ts";
import { parseOutreachMode } from "../src/lib/axiom/outreach-queue.ts";
import { renderTouch } from "../src/lib/axiom/outreach-live-optimizer.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const origin = (process.env.NEXT_PUBLIC_APP_URL || "https://www.rankbotapp.com").replace(/\/$/, "");
const mode = parseOutreachMode(process.env.OUTREACH_MODE || "simulation");

const freezeWeek: AreaWeatherDay[] = [
  { date: "2026-12-04", tempMinF: 28, tempMaxF: 44, precipitationIn: 0.12, windGustMph: 24 },
  { date: "2026-12-05", tempMinF: 26, tempMaxF: 40, precipitationIn: 0.05, windGustMph: 22 },
];

function briefFor(city: string, niche: "plumbing" | "electrical") {
  const weather = buildWeatherBrief({ days: freezeWeek });
  const holidays = buildHolidayBrief({ now: new Date(), publicHolidays: [], niche });
  const competitors = buildCompetitorBrief({
    city,
    county: "Josephine County",
    state: "OR",
    niche,
    count: 12,
    avgReviewScore: 4.2,
    withoutOnlineBooking: 9,
  });
  return {
    generatedAt: new Date().toISOString(),
    city,
    state: "OR",
    county: "Josephine",
    niche,
    coords: { lat: 42.44, lng: -123.33 },
    weather,
    holidays,
    competitors,
    hooks: [weather.headline, competitors.gaps[0] || competitors.headline],
    contractorSummary: [weather.headline, competitors.gaps[0]].filter(Boolean).join(" + "),
  };
}

const csv = readFileSync(join(root, "docs/desk-seed-company-videos.csv"), "utf8");
const rows = parseDeskSeedCompanyVideosCsv(csv);

const report = rows.map((row) => {
  const previewUrl =
    outreachDestination(origin, {
      businessName: row.businessName,
      tradeType: row.tradeType,
      tradeLabel: row.tradeType,
      county: row.county,
      leadSlug: row.leadSlug,
      leadId: `lead_${row.leadSlug}`,
      city: row.city,
      phone: row.contactPhone,
    }) ?? founderOfferPitchUrl(origin, { leadSlug: row.leadSlug, county: row.county });

  const presentation = outreachPresentationForVisualMode(row.visualMode);
  const smsBody = applyClaimUrl(presentation.sms, previewUrl)
    .replaceAll("{business}", row.outreachDisplayName)
    .replaceAll("{owner}", row.outreachDisplayName);
  const emailBody = applyClaimUrl(presentation.emailBody, previewUrl)
    .replaceAll("{business}", row.outreachDisplayName)
    .replaceAll("{owner}", row.outreachDisplayName);
  const emailSubject = presentation.emailSubject.replaceAll("{business}", row.outreachDisplayName);

  const trickle = renderTouch("b", 1, "sms", { businessName: row.outreachDisplayName }, previewUrl);
  const areaBrief = briefFor(row.city, row.niche === "electrical" ? "electrical" : "plumbing");
  const areaSignals: DemandSignal[] = areaBriefToDemandSignals(areaBrief, "97526");
  const posts = stageWeeklyPosts({
    shopId: `shop_${row.shopSlug}`,
    shopName: row.outreachDisplayName,
    slug: row.shopSlug,
    city: row.city,
    state: row.state,
    niche: row.niche === "electrical" ? "electrical" : "plumbing",
    zipCode: "97526",
    origin,
    signals: areaSignals,
    areaBrief,
  });
  const approvalToken = mintApprovalToken();

  return {
    leadSlug: row.leadSlug,
    businessName: row.businessName,
    phone: row.contactPhone,
    email: row.contactEmail || null,
    outreachMode: mode,
    liveSend: false,
    previewUrl,
    sms: { body: smsBody },
    email: { subject: emailSubject, body: emailBody },
    trickleTouch1Sms: trickle.body,
    weeklyCollage: {
      postCount: posts.length,
      themes: posts.map((p) => p.seasonalTheme),
      sampleCaption: posts[0]?.caption ?? "",
    },
    approvalUrl: `${origin}/t/${row.shopSlug}/approve?token=${approvalToken}`,
    areaBriefSummary: areaBrief.contractorSummary,
  };
});

console.log(JSON.stringify({ generatedAt: new Date().toISOString(), outreachMode: mode, shops: report }, null, 2));