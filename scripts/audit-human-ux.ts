/**
 * Human UX audit: Playwright captures + vision-model persona review.
 *
 *   npm run audit:human-ux
 *   BASE_URL=https://… tsx scripts/audit-human-ux.ts
 */
import { createOpenAI } from "@ai-sdk/openai";
import { generateObject, generateText } from "ai";
import { config as loadDotenv } from "dotenv";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, devices, type Page } from "playwright";
import sharp from "sharp";
import { z } from "zod";
import {
  applyClaimUrl,
  outreachPresentationForVisualMode,
} from "../src/lib/axiom/outreach-desk.ts";
import {
  DESK_SEED_SLUGS,
  parseDeskSeedCompanyVideosCsv,
  type DeskSeedCompanyRow,
} from "../src/lib/axiom/desk-seed-company-videos.ts";
import { renderOutreachMessage } from "../src/lib/axiom/funnel.ts";
import { renderTouch, withTrickleTracking } from "../src/lib/axiom/outreach-live-optimizer.ts";
import { outreachDestination } from "../src/lib/axiom/preview-link.ts";
import {
  renderNicheMatrix,
  runAllNicheAudits,
  type NicheResult,
} from "./audit-human-ux-niche-runner.ts";

loadDotenv({ path: ".env.local" });
loadDotenv({ path: ".env" });

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = join(ROOT, "test-results", "ux-audit");

const BASE = (
  process.env.BASE_URL ||
  process.env.E2E_BASE_URL ||
  process.env.VERIFY_BASE_URL ||
  "http://127.0.0.1:3000"
).replace(/\/$/, "");

const STOREFRONT_SLUG_CANDIDATES = [
  process.env.AUDIT_SLUG?.trim(),
  ...DESK_SEED_SLUGS,
].filter((value): value is string => Boolean(value));

const LANDING_FRAME_TITLE = "AXIOM";

const PERSONAS = [
  {
    id: "skeptical-owner",
    title: "Skeptical Local Plumbing/Electrical Owner",
    brief:
      "You are a busy, skeptical plumbing or electrical shop owner on your phone between jobs. You have 5 seconds. Judge comprehension, hook strength, skepticism triggers, and CTA friction. You hate SaaS jargon and stock-photo vibes.",
  },
  {
    id: "emergency-homeowner",
    title: "Emergency Homeowner on Mobile",
    brief:
      "You have a burst pipe or sparking panel at 10pm on a phone with one hand. Judge trust, speed-to-book, visual credibility, and whether you would call or book now.",
  },
  {
    id: "saas-critic",
    title: "Elite SaaS Design Critic",
    brief:
      "Compare against ServiceTitan, Housecall Pro, Jobber, and Podium. Judge typography, contrast, visual clutter, and asset realism. Be brutally specific.",
  },
] as const;

type ViewportId = "mobile" | "desktop";

type ExtractedCopy = {
  headlines: string[];
  ctas: string[];
  pricing: string[];
  readingOrder: string[];
};

type CaptureBundle = {
  id: string;
  label: string;
  path: string;
  viewport: ViewportId;
  viewportLabel: string;
  fullPagePng: string;
  aboveFoldPng: string;
  copy: ExtractedCopy;
  status: number;
};

type OutreachFlowArtifacts = {
  deskSmsBody: string;
  trickleTouch1SmsBody: string;
  previewPath: string;
  lead: DeskSeedCompanyRow;
  smsMockPng: string;
};

const reviewSchema = z.object({
  summary: z.string(),
  scores: z.object({
    comprehension: z.number().min(1).max(10),
    conversionReadiness: z.number().min(1).max(10),
  }),
  frictionPoints: z.array(
    z.object({
      where: z.string(),
      issue: z.string(),
      impact: z.enum(["critical", "high", "medium", "low"]),
    }),
  ),
  copyRewrites: z.array(
    z.object({
      current: z.string(),
      suggested: z.string(),
      rationale: z.string(),
    }),
  ),
  visualFixes: z.array(
    z.object({
      issue: z.string(),
      fix: z.string(),
      impact: z.enum(["critical", "high", "medium", "low"]),
    }),
  ),
});

type PersonaReview = z.infer<typeof reviewSchema> & { personaId: string; personaTitle: string; source: "vision" | "local" };

const IMPACT_RANK: Record<string, number> = { critical: 4, high: 3, medium: 2, low: 1 };

function slugPath(slug: string): string {
  const niche = slug.includes("electric") ? "electrical" : "plumbing";
  return `/t/${slug}?niche=${niche}&greet=1`;
}

function isLandingDocumentPath(path: string): boolean {
  return path === "/" || path.startsWith("/?");
}

async function waitForServer(base: string, timeoutMs = 90_000): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(base, { redirect: "manual", signal: AbortSignal.timeout(4_000) });
      if (res.ok || res.status < 500) return;
    } catch {
      // retry
    }
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
  throw new Error(`Server not reachable at ${base}. Start with npm run dev or set BASE_URL.`);
}

function stedfastFallback(): DeskSeedCompanyRow {
  return {
    leadSlug: "stedfast-plumbing-drain",
    businessName: "STEDFAST PLUMBING & DRAIN",
    outreachDisplayName: "Stedfast Plumbing & Drain",
    contactPhone: "(541) 660-3545",
    contactEmail: "",
    city: "Grants Pass",
    county: "Josephine",
    state: "OR",
    tradeType: "plumbing",
    niche: "plumbing",
    heroImageUrl: "/media/stedfast-plumbing-drain.png",
    heroVideoUrl: "",
    visualMode: "custom_hero",
    visualStatus: "approved",
    website: "",
    shopSlug: "stedfast-plumbing-drain",
    batchOrder: 1,
  };
}

function loadDeskSeedLead(): DeskSeedCompanyRow {
  const csvPath = join(ROOT, "docs", "desk-seed-company-videos.csv");
  if (!existsSync(csvPath)) return stedfastFallback();
  try {
    const rows = parseDeskSeedCompanyVideosCsv(readFileSync(csvPath, "utf8"));
    return rows.find((row) => row.leadSlug.includes("stedfast")) ?? rows[0] ?? stedfastFallback();
  } catch {
    return stedfastFallback();
  }
}

function buildOutreachFlow(base: string): OutreachFlowArtifacts {
  const lead = loadDeskSeedLead();
  const previewUrl =
    outreachDestination(base, {
      businessName: lead.businessName,
      tradeType: lead.tradeType,
      tradeLabel: lead.tradeType,
      county: lead.county,
      leadSlug: lead.leadSlug,
      leadId: `lead_${lead.leadSlug}`,
      city: lead.city,
      phone: lead.contactPhone,
      greet: true,
    }) ?? `${base}/?b=${encodeURIComponent(lead.leadSlug)}&trade=plumbing`;
  const presentation = outreachPresentationForVisualMode(lead.visualMode);
  const deskSmsBody = renderOutreachMessage(
    applyClaimUrl(presentation.sms, previewUrl),
    {
      business: lead.outreachDisplayName,
      url: previewUrl,
      city: lead.city,
      county: lead.county,
      owner: lead.outreachDisplayName,
    },
  );
  const tracked = withTrickleTracking(previewUrl, "b");
  const trickleTouch1SmsBody = renderTouch("b", 1, "sms", { businessName: lead.outreachDisplayName }, tracked).body;
  const previewPath = new URL(previewUrl).pathname + new URL(previewUrl).search;
  return {
    deskSmsBody,
    trickleTouch1SmsBody,
    previewPath,
    lead,
    smsMockPng: join(OUT_DIR, "outreach-flow", "mobile", "sms-mock-above-fold.png"),
  };
}

function copyLooksPopulated(copy: ExtractedCopy): boolean {
  if (copy.readingOrder.some((line) => /page not found/i.test(line))) return false;
  if (copy.headlines.length > 0) return true;
  return copy.ctas.some((cta) => /book|call|help|dispatch|plumb|electric|\$1/i.test(cta));
}

async function waitForLandingDocument(page: Page): Promise<void> {
  await page.waitForSelector(`[data-ux-audit="landing-critical"] h1`, { timeout: 25_000 });
  await page.locator('[data-ux-audit="landing-thumb-cta"]').waitFor({ state: "attached", timeout: 25_000 });
  const landing = page.frameLocator(`iframe[title="${LANDING_FRAME_TITLE}"]`);
  await landing
    .locator("#showcaseHeadline, #heroH1, .ph.front .ph-loop")
    .first()
    .waitFor({ state: "visible", timeout: 30_000 });
  await page.waitForLoadState("load").catch(() => undefined);
}

async function waitForStorefrontDocument(page: Page): Promise<void> {
  await page.waitForLoadState("domcontentloaded");
  await page
    .locator("h1, [data-storefront-hero], #brand")
    .first()
    .waitFor({ state: "visible", timeout: 25_000 })
    .catch(() => undefined);
  await page.waitForLoadState("load").catch(() => undefined);
}

async function resolveStorefrontPath(page: Page): Promise<{ slug: string; path: string }> {
  for (const slug of STOREFRONT_SLUG_CANDIDATES) {
    const path = slugPath(slug);
    const res = await page.goto(`${BASE}${path}`, { waitUntil: "domcontentloaded", timeout: 45_000 }).catch(() => null);
    if (!res?.ok()) continue;
    await waitForStorefrontDocument(page);
    const copy = await extractCopy(page);
    if (copyLooksPopulated(copy)) return { slug, path };
  }
  const fallback = DESK_SEED_SLUGS[0];
  return { slug: fallback, path: slugPath(fallback) };
}

const EXTRACT_COPY_SCRIPT = `(() => {
  const fold = window.innerHeight * 0.92;
  const isVisible = (el) => {
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 2 && rect.height > 2 && rect.top < fold && rect.bottom > 4;
  };
  const clean = (value) => value.replace(/\\s+/g, " ").trim();
  const uniq = (rows) => {
    const seen = new Set();
    const out = [];
    for (const row of rows) {
      const key = row.toLowerCase();
      if (!row || seen.has(key)) continue;
      seen.add(key);
      out.push(row);
    }
    return out;
  };
  const headlineEls = Array.from(document.querySelectorAll("h1,h2,h3,[role='heading']")).filter(isVisible);
  const headlines = uniq(headlineEls.map((el) => clean(el.textContent || ""))).slice(0, 12);
  const ctaEls = Array.from(document.querySelectorAll("button,a[href],[role='button'],input[type='submit']")).filter(isVisible);
  const ctas = uniq(
    ctaEls
      .map((el) => clean(el.textContent || el.value || ""))
      .filter((text) => text.length > 0 && text.length < 120),
  ).slice(0, 20);
  const readingOrder = uniq(
    Array.from(document.querySelectorAll("h1,h2,h3,p,li,button,a,[role='button']"))
      .filter(isVisible)
      .map((el) => {
        const rect = el.getBoundingClientRect();
        return { y: rect.top, x: rect.left, text: clean(el.textContent || "") };
      })
      .filter((row) => row.text.length > 0)
      .sort((a, b) => a.y - b.y || a.x - b.x)
      .map((row) => row.text),
  ).slice(0, 40);
  const pricing = readingOrder.filter((line) => /\\$\\d/.test(line) || /\\/mo\\b/i.test(line) || /14-?day/i.test(line));
  return { headlines, ctas, pricing, readingOrder };
})()`;

function mergeCopy(a: ExtractedCopy, b: ExtractedCopy): ExtractedCopy {
  const uniq = (rows: string[]) => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const row of rows) {
      const key = row.toLowerCase();
      if (!row || seen.has(key)) continue;
      seen.add(key);
      out.push(row);
    }
    return out;
  };
  return {
    headlines: uniq([...a.headlines, ...b.headlines]),
    ctas: uniq([...a.ctas, ...b.ctas]),
    pricing: uniq([...a.pricing, ...b.pricing]),
    readingOrder: uniq([...a.readingOrder, ...b.readingOrder]),
  };
}

async function extractCopyFromFrame(frame: import("playwright").Frame): Promise<ExtractedCopy> {
  return frame.evaluate(EXTRACT_COPY_SCRIPT);
}

async function extractCopy(page: Page): Promise<ExtractedCopy> {
  let merged: ExtractedCopy = { headlines: [], ctas: [], pricing: [], readingOrder: [] };
  try {
    merged = await page.evaluate(EXTRACT_COPY_SCRIPT);
  } catch {
    // navigation in flight
  }
  const iframe = page.frames().find((row) => row.url().includes("/landing-v2.html"));
  if (iframe) {
    try {
      merged = mergeCopy(merged, await extractCopyFromFrame(iframe));
    } catch {
      // iframe still loading
    }
  }
  return merged;
}

async function captureRoute(
  page: Page,
  id: string,
  label: string,
  path: string,
  viewport: ViewportId,
  viewportLabel: string,
): Promise<CaptureBundle> {
  const folder = join(OUT_DIR, id, viewport);
  mkdirSync(folder, { recursive: true });
  const fullPagePng = join(folder, "full-page.png");
  const aboveFoldPng = join(folder, "above-fold.png");
  const res = await page.goto(`${BASE}${path}`, { waitUntil: "domcontentloaded", timeout: 60_000 }).catch(() => null);
  if (isLandingDocumentPath(path)) {
    await waitForLandingDocument(page);
  } else if (path.startsWith("/t/")) {
    await waitForStorefrontDocument(page);
  } else {
    await page.waitForLoadState("load").catch(() => undefined);
  }
  await page.waitForTimeout(400);
  await page.screenshot({ path: fullPagePng, fullPage: true, type: "png" }).catch(() => undefined);
  await page.screenshot({ path: aboveFoldPng, fullPage: false, type: "png" }).catch(() => undefined);
  const copy = await extractCopy(page);
  writeFileSync(join(folder, "copy.json"), JSON.stringify(copy, null, 2));
  return {
    id,
    label,
    path,
    viewport,
    viewportLabel,
    fullPagePng,
    aboveFoldPng,
    copy,
    status: res?.status() ?? 0,
  };
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

async function captureSmsMock(page: Page, smsBody: string, outPath: string): Promise<void> {
  mkdirSync(dirname(outPath), { recursive: true });
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"/><meta name="viewport" content="width=390,height=844"/><style>
  body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;background:#000;color:#fff}
  .shell{max-width:390px;margin:0 auto;min-height:844px;background:linear-gradient(#101015,#050507);padding:18px 14px 28px}
  .status{font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#8e8e93;text-align:center;margin-bottom:10px}
  .thread{max-width:320px;margin:0 auto}
  .bubble{background:#34c759;color:#041407;border-radius:20px;border-bottom-left-radius:6px;padding:12px 14px;font-size:15px;line-height:1.35;white-space:pre-wrap}
  .meta{margin-top:8px;font-size:10px;color:#8e8e93;text-align:center}
  </style></head><body><div class="shell"><div class="status">Messages · now</div><div class="thread"><div class="bubble">${escapeHtml(smsBody)}</div><div class="meta">AXIOM outreach · tap link to preview</div></div></div></body></html>`;
  await page.setContent(html, { waitUntil: "domcontentloaded" });
  await page.screenshot({ path: outPath, fullPage: false, type: "png" });
}

async function compressForVision(filePath: string): Promise<Buffer | null> {
  if (!existsSync(filePath)) return null;
  try {
    return await sharp(filePath).resize({ width: 1024, withoutEnlargement: true }).jpeg({ quality: 68 }).toBuffer();
  } catch {
    return null;
  }
}

function visionClient(): { model: ReturnType<ReturnType<typeof createOpenAI>["chat"]>; label: string } | null {
  const openaiKey = process.env.OPENAI_API_KEY?.trim();
  if (openaiKey) {
    const openai = createOpenAI({ apiKey: openaiKey });
    return { model: openai.chat("gpt-4o"), label: "OpenAI gpt-4o" };
  }
  const xaiKey = process.env.XAI_API_KEY?.trim();
  if (xaiKey) {
    const xai = createOpenAI({ apiKey: xaiKey, baseURL: "https://api.x.ai/v1", name: "xai" });
    return { model: xai.chat("grok-2-vision-1212"), label: "xAI grok-2-vision-1212" };
  }
  return null;
}

function localPersonaReview(personaId: string, personaTitle: string, captures: CaptureBundle[]): PersonaReview {
  const mobileHome = captures.find((row) => row.id === "axiom-home" && row.viewport === "mobile");
  const friction: PersonaReview["frictionPoints"] = [];
  const rewrites: PersonaReview["copyRewrites"] = [];
  const visuals: PersonaReview["visualFixes"] = [];

  const firstScreen = [
    ...(mobileHome?.copy.headlines ?? []),
    ...(mobileHome?.copy.pricing ?? []),
    ...(mobileHome?.copy.readingOrder.slice(0, 8) ?? []),
  ].join(" · ");
  if (!/\$1|book|call|emergency|24\/7|claim/i.test(firstScreen)) {
    friction.push({
      where: "Axiom home · mobile first screen",
      issue: "The first visible lines do not state price, emergency relief, or a one-tap book/call action.",
      impact: "critical",
    });
  }
  const dollarCtAs =
    mobileHome?.copy.ctas.filter((cta) => /\$1|claim.*\$1|unlock for \$1/i.test(cta)) ?? [];
  if (dollarCtAs.length > 1) {
    friction.push({
      where: "Axiom home · mobile above-the-fold",
      issue: `Multiple competing $1 CTAs visible (${dollarCtAs.join(" · ")}).`,
      impact: "high",
    });
  }
  const navCompetitors =
    mobileHome?.copy.ctas.filter((cta) => /why axiom|live apps|pricing|faq/i.test(cta)) ?? [];
  if (navCompetitors.length > 0 && dollarCtAs.length > 0) {
    friction.push({
      where: "Axiom home · mobile nav",
      issue: "Secondary nav links still compete with the primary $1 action above the fold.",
      impact: "medium",
    });
  }
  if (mobileHome && mobileHome.copy.ctas.length > 8) {
    friction.push({
      where: "Axiom home · mobile",
      issue: `Too many competing CTAs (${mobileHome.copy.ctas.length}) above the fold.`,
      impact: "high",
    });
  }
  const jargon = /neural|generate|hex|accent color|studio/i.test(firstScreen);
  if (jargon) {
    rewrites.push({
      current: firstScreen.slice(0, 140),
      suggested: "Get more calls tonight — $1 for 14 days, then $150/mo only if real leads book.",
      rationale: "Replace builder jargon with owner-outcome language.",
    });
  }
  if (personaId === "saas-critic" && dollarCtAs.length > 1) {
    visuals.push({
      issue: "HUD chrome competes with primary CTA on mobile hero.",
      fix: "Collapse secondary nav and pin one electric-cyan book/call bar in the thumb zone.",
      impact: "high",
    });
  }

  return {
    personaId,
    personaTitle,
    source: "local",
    summary: `${personaTitle}: local rubric only (no vision API key).`,
    scores: { comprehension: jargon ? 5 : 7, conversionReadiness: friction.length > 1 ? 5 : 7 },
    frictionPoints: friction,
    copyRewrites: rewrites,
    visualFixes: visuals,
  };
}

async function runPersonaVision(
  persona: (typeof PERSONAS)[number],
  captures: CaptureBundle[],
  outreach: OutreachFlowArtifacts,
  modelPack: NonNullable<ReturnType<typeof visionClient>>,
): Promise<PersonaReview> {
  const imagePaths = [
    captures.find((row) => row.id === "axiom-home" && row.viewport === "mobile")?.aboveFoldPng,
    captures.find((row) => row.id === "storefront" && row.viewport === "mobile")?.aboveFoldPng,
    captures.find((row) => row.id === "outreach-landing" && row.viewport === "mobile")?.aboveFoldPng,
    outreach.smsMockPng,
    captures.find((row) => row.id === "axiom-home" && row.viewport === "desktop")?.aboveFoldPng,
    captures.find((row) => row.id === "storefront" && row.viewport === "desktop")?.aboveFoldPng,
  ].filter((value): value is string => Boolean(value));

  const copyDigest = captures
    .map(
      (row) =>
        `## ${row.label} (${row.viewportLabel})\nPath: ${row.path}\nHeadlines: ${row.copy.headlines.join(" | ")}\nCTAs: ${row.copy.ctas.join(" | ")}\nPricing: ${row.copy.pricing.join(" | ")}\nReading order:\n${row.copy.readingOrder.map((line) => `- ${line}`).join("\n")}`,
    )
    .join("\n\n");

  const content: Array<{ type: "text"; text: string } | { type: "image"; image: Buffer; mimeType: "image/jpeg" }> = [
    {
      type: "text",
      text: [
        persona.brief,
        "",
        "Audit Axiom (trade SaaS + storefront). Use ONLY captured copy and screenshots.",
        "Return sharp friction points, exact copy rewrites (quote current strings from the digest), and visual fixes ranked by conversion impact.",
        "",
        `Outreach desk SMS (owner receives):\n${outreach.deskSmsBody}`,
        "",
        `Trickle touch-1 SMS (variant b):\n${outreach.trickleTouch1SmsBody}`,
        "",
        copyDigest,
      ].join("\n"),
    },
  ];

  for (const filePath of imagePaths) {
    const image = await compressForVision(filePath);
    if (image && image.length < 1_400_000) {
      content.push({ type: "image", image, mimeType: "image/jpeg" });
    }
  }

  try {
    const { object } = await generateObject({
      model: modelPack.model,
      schema: reviewSchema,
      messages: [{ role: "user", content }],
      temperature: 0.2,
    });
    return { ...object, personaId: persona.id, personaTitle: persona.title, source: "vision" };
  } catch {
    const { text } = await generateText({
      model: modelPack.model,
      messages: [{ role: "user", content }],
      temperature: 0.2,
      maxOutputTokens: 1_800,
    });
    return {
      personaId: persona.id,
      personaTitle: persona.title,
      source: "vision",
      summary: text.trim() || `${persona.title} review incomplete.`,
      scores: { comprehension: 6, conversionReadiness: 6 },
      frictionPoints: [],
      copyRewrites: [],
      visualFixes: [],
    };
  }
}

type RankedItem =
  | { kind: "friction"; impact: string; line: string }
  | { kind: "copy"; impact: string; line: string }
  | { kind: "visual"; impact: string; line: string };

function rankFixes(reviews: PersonaReview[]): RankedItem[] {
  const rows: RankedItem[] = [];
  for (const review of reviews) {
    for (const point of review.frictionPoints) {
      rows.push({
        kind: "friction",
        impact: point.impact,
        line: `**${point.where}** — ${point.issue} _(${review.personaTitle})_`,
      });
    }
    for (const row of review.copyRewrites) {
      rows.push({
        kind: "copy",
        impact: "high",
        line: `“${row.current}” → “${row.suggested}” — ${row.rationale} _(${review.personaTitle})_`,
      });
    }
    for (const row of review.visualFixes) {
      rows.push({
        kind: "visual",
        impact: row.impact,
        line: `${row.issue} → ${row.fix} _(${review.personaTitle})_`,
      });
    }
  }
  return rows.sort((a, b) => (IMPACT_RANK[b.impact] ?? 0) - (IMPACT_RANK[a.impact] ?? 0));
}

function renderReport(
  captures: CaptureBundle[],
  outreach: OutreachFlowArtifacts,
  reviews: PersonaReview[],
  visionLabel: string,
  storefrontSlug: string,
  nicheResults: NicheResult[],
): string {
  const ranked = rankFixes(reviews);
  const shotTable = captures
    .map(
      (row) =>
        `| ${row.label} | ${row.viewportLabel} | \`${row.path}\` | \`${row.aboveFoldPng.replace(/\\/g, "/")}\` | ${row.status || "—"} |`,
    )
    .join("\n");

  const personaBlocks = reviews
    .map((review) => {
      const friction = review.frictionPoints.length
        ? review.frictionPoints.map((row) => `- **[${row.impact}]** ${row.where}: ${row.issue}`).join("\n")
        : "- None flagged.";
      const rewrites = review.copyRewrites.length
        ? review.copyRewrites.map((row) => `- “${row.current}” → “${row.suggested}” — ${row.rationale}`).join("\n")
        : "- None.";
      const visuals = review.visualFixes.length
        ? review.visualFixes.map((row) => `- **[${row.impact}]** ${row.issue} → ${row.fix}`).join("\n")
        : "- None.";
      return [
        `### ${review.personaTitle}`,
        "",
        `**Source:** ${review.source === "vision" ? visionLabel : "local rubric"} · **Comprehension:** ${review.scores.comprehension}/10 · **Conversion readiness:** ${review.scores.conversionReadiness}/10`,
        "",
        review.summary,
        "",
        "**Friction**",
        friction,
        "",
        "**Copy rewrites**",
        rewrites,
        "",
        "**Visual fixes**",
        visuals,
        "",
      ].join("\n");
    })
    .join("\n");

  const rankedList = ranked.length
    ? ranked.map((row, index) => `${index + 1}. **[${row.impact}]** (${row.kind}) ${row.line}`).join("\n")
    : "1. No ranked fixes produced.";

  return [
    "# Human UX audit",
    "",
    `**Generated:** ${new Date().toISOString()}`,
    `**Base URL:** ${BASE}`,
    `**Vision reviewer:** ${visionLabel}`,
    `**Storefront slug resolved:** \`${storefrontSlug}\``,
    "",
    "## Outreach SMS + landing flow",
    "",
    "**Desk presentation SMS (exact):**",
    "",
    "```",
    outreach.deskSmsBody,
    "```",
    "",
    "**Trickle touch-1 SMS (variant b, exact):**",
    "",
    "```",
    outreach.trickleTouch1SmsBody,
    "```",
    "",
    `**Landing preview path:** \`${outreach.previewPath}\``,
    "",
    `**SMS mock screenshot:** \`${outreach.smsMockPng.replace(/\\/g, "/")}\``,
    "",
    "## Captures",
    "",
    "| Surface | Viewport | Path | Above-fold PNG | HTTP |",
    "| --- | --- | --- | --- | ---: |",
    shotTable,
    "",
    "## Persona findings",
    "",
    personaBlocks,
    "## Ranked fixes (conversion impact)",
    "",
    rankedList,
    "",
    "## Eight-niche matrix",
    "",
    renderNicheMatrix(nicheResults),
    "",
    `**Niches passing:** ${nicheResults.filter((row) => row.ok).length}/${nicheResults.length}`,
    "",
  ].join("\n");
}

function renderNicheAuditMd(base: string, results: NicheResult[]): string {
  const blocks = results.map((row) => {
    const lines = row.steps.map((step) => `- ${step.ok ? "PASS" : "FAIL"} **${step.step}** — ${step.detail}`);
    return [`### ${row.id} — ${row.ok ? "PASS" : "FAIL"}`, "", ...lines, ""].join("\n");
  });
  return [
    "# Eight-niche UX audit",
    "",
    `**Generated:** ${new Date().toISOString()}`,
    `**Base URL:** ${base}`,
    "",
    renderNicheMatrix(results),
    "",
    "## Per-niche steps",
    "",
    blocks.join("\n"),
  ].join("\n");
}

async function main(): Promise<void> {
  mkdirSync(OUT_DIR, { recursive: true });
  await waitForServer(BASE);

  const outreach = buildOutreachFlow(BASE);
  writeFileSync(join(OUT_DIR, "outreach-sms-desk.txt"), outreach.deskSmsBody);
  writeFileSync(join(OUT_DIR, "outreach-sms-trickle-touch1.txt"), outreach.trickleTouch1SmsBody);
  writeFileSync(join(OUT_DIR, "outreach-preview-path.txt"), outreach.previewPath);

  const browser = await chromium.launch({
    headless: true,
    timeout: 20_000,
    args: [
      "--disable-gpu",
      "--disable-dev-shm-usage",
      "--disable-extensions",
      "--disable-background-networking",
      "--no-first-run",
      "--no-default-browser-check",
    ],
  });
  const captures: CaptureBundle[] = [];
  let storefrontSlug = STOREFRONT_SLUG_CANDIDATES[0] ?? "stedfast-plumbing-drain";
  let storefrontPath = slugPath(storefrontSlug);
  let nicheResults: NicheResult[] = [];

  try {
    const mobileContext = await browser.newContext({
      ...devices["iPhone 14"],
    });
    const desktopContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const mobilePage = await mobileContext.newPage();
    const desktopPage = await desktopContext.newPage();

    const resolved = await resolveStorefrontPath(mobilePage);
    storefrontSlug = resolved.slug;
    storefrontPath = resolved.path;

    const flushNicheProgress = (row: NicheResult) => {
      nicheResults.push(row);
      writeFileSync(join(OUT_DIR, "niche-results.json"), JSON.stringify(nicheResults, null, 2));
      writeFileSync(join(OUT_DIR, "NICHE-AUDIT.md"), renderNicheAuditMd(BASE, nicheResults));
    };
    process.stdout.write("[audit:human-ux] eight-niche matrix (mobile)…\n");
    nicheResults = await runAllNicheAudits(ROOT, BASE, mobileContext, flushNicheProgress);

    const routes: { id: string; label: string; path: string }[] = [
      { id: "axiom-home", label: "AXIOM main landing", path: "/" },
      { id: "storefront", label: `Tenant storefront (${storefrontSlug})`, path: storefrontPath },
      { id: "outreach-landing", label: "Outreach landing preview", path: outreach.previewPath },
    ];

    for (const route of routes) {
      captures.push(await captureRoute(mobilePage, route.id, route.label, route.path, "mobile", "390×844 · iPhone 14"));
      captures.push(
        await captureRoute(desktopPage, route.id, route.label, route.path, "desktop", "1440×900"),
      );
    }

    await captureSmsMock(mobilePage, outreach.deskSmsBody, outreach.smsMockPng);

    await mobileContext.close();
    await desktopContext.close();
  } finally {
    await browser.close();
  }

  const modelPack = visionClient();
  const visionLabel = modelPack?.label ?? "local rubric (set OPENAI_API_KEY or XAI_API_KEY)";
  const reviews: PersonaReview[] = [];
  for (const persona of PERSONAS) {
    if (modelPack) {
      reviews.push(await runPersonaVision(persona, captures, outreach, modelPack));
    } else {
      reviews.push(localPersonaReview(persona.id, persona.title, captures));
    }
  }

  const manifest = {
    generatedAt: new Date().toISOString(),
    base: BASE,
    visionLabel,
    storefrontSlug,
    outreach: {
      previewPath: outreach.previewPath,
      deskSmsSha: createHash("sha256").update(outreach.deskSmsBody).digest("hex").slice(0, 12),
    },
    captures: captures.map((row) => ({
      id: row.id,
      viewport: row.viewport,
      path: row.path,
      aboveFoldPng: row.aboveFoldPng,
      status: row.status,
    })),
    reviews,
    nicheResults,
  };
  writeFileSync(join(OUT_DIR, "manifest.json"), JSON.stringify(manifest, null, 2));
  writeFileSync(join(OUT_DIR, "niche-results.json"), JSON.stringify(nicheResults, null, 2));

  const nicheReportPath = join(OUT_DIR, "NICHE-AUDIT.md");
  writeFileSync(nicheReportPath, renderNicheAuditMd(BASE, nicheResults));

  const report = renderReport(captures, outreach, reviews, visionLabel, storefrontSlug, nicheResults);
  const reportPath = join(OUT_DIR, "REPORT.md");
  writeFileSync(reportPath, report);
  process.stdout.write(`Wrote ${reportPath}\n`);
  process.stdout.write(`Wrote ${nicheReportPath}\n`);
  process.stdout.write(`${renderNicheMatrix(nicheResults)}\n`);
  process.stdout.write(`${report.split("\n").slice(0, 24).join("\n")}\n`);

  if (nicheResults.length > 0 && nicheResults.some((row) => !row.ok)) {
    process.exitCode = 1;
  }
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  process.stderr.write(`audit-human-ux failed: ${message}\n`);
  process.exitCode = 1;
});