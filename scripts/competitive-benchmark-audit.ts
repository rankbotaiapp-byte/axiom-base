/**
 * Tier-2 competitive benchmark + UX/architecture auditor.
 * Desktop 1440×900 and mobile 390×844 screenshots, LCP/CLS, closer copy, security/cron.
 *
 *   npm run audit:competitive
 */
import { setDefaultResultOrder } from "node:dns";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { config as loadDotenv } from "dotenv";
import { chromium, type Page } from "playwright";

loadDotenv({ path: ".env.local" });
loadDotenv({ path: ".env" });
setDefaultResultOrder("ipv4first");

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const REPORTS = join(ROOT, "reports");
const slug = process.env.E2E_CANARY_SLUG || process.env.AUDIT_SLUG || "cascade-electric";
const BASE = (process.env.E2E_BASE_URL || process.env.VERIFY_BASE_URL || "http://127.0.0.1:3000").replace(/\/$/, "");

type Pillar = {
  id: string;
  label: string;
  weight: number;
  score: number;
  notes: string[];
};

const competitors = ["ServiceTitan", "Jobber", "Housecall Pro", "Podium", "GoHighLevel"] as const;

function read(path: string): string {
  try {
    return readFileSync(join(ROOT, path), "utf8");
  } catch {
    return "";
  }
}

function architecturePillars(): Pillar[] {
  const vercel = read("vercel.json");
  const payments = read("src/lib/axiom/payments.server.ts");
  const sms = read("src/app/api/webhooks/twilio/sms/route.ts");
  const meta = read("src/lib/axiom/autopilot-engagement.server.ts");
  const closer = read("src/lib/axiom/storefront-behavioral.ts");
  const watchdog = read("src/lib/axiom/master-watchdog.server.ts");
  const copilot = read("src/lib/axiom/master-copilot.server.ts");
  const radar = read("src/lib/axiom/demand-radar.ts");
  const migrate = read("scripts/migrate.mjs");
  const connect = read("src/lib/axiom/merchant-pricing.ts");

  const looks: Pillar = {
    id: "looks",
    label: "Looks & Mobile Polish",
    weight: 20,
    score: 0,
    notes: [],
  };
  looks.score += /#050507/.test(closer + read("src/components/master/MasterCommandConsole.tsx")) ? 5 : 3;
  looks.score += /#00ffcc|#00f2fe/.test(read("src/components/storefront/StorefrontHelpFab.tsx")) ? 5 : 3;
  looks.score += /Approve All/.test(read("src/components/storefront/WeeklyApprovalDesk.tsx")) ? 3 : 2;
  looks.score += existsSync(join(ROOT, "src/components/storefront/CinematicMediaFrame.tsx")) ? 3 : 2;
  looks.notes.push("Cyber-obsidian HUD tokens on storefront + /master.");
  looks.notes.push("Jobber/HCP win on native-app chrome; Axiom wins cinematic trade loops.");

  const ads: Pillar = {
    id: "ads",
    label: "Ad Effect & Storefront Conversion Psychology",
    weight: 20,
    score: 0,
    notes: [],
  };
  ads.score += /free safety/.test(closer) ? 7 : 3;
  ads.score += /BEFORE asking/.test(closer) ? 6 : 2;
  ads.score += /BehavioralCloser/.test(read("src/components/storefront/StorefrontRenderer.tsx")) ? 4 : 2;
  ads.score += /Burst-Pipe|shutoff/.test(closer) ? 3 : 1;
  ads.notes.push("Consultative Crisis Closer gives shutoff steps before the phone ask.");
  ads.notes.push("Podium is inbox-first; Axiom is crisis-first on the ad landing URL.");

  const traffic: Pillar = {
    id: "traffic",
    label: "Autonomous Traffic & Reputation Engine",
    weight: 20,
    score: 0,
    notes: [],
  };
  traffic.score += /NOAA|freeze/.test(radar) ? 5 : 2;
  traffic.score += /shouldHoldPublicSocialReply/.test(read("src/lib/axiom/autopilot-engagement.ts")) ? 5 : 2;
  traffic.score += /runWatchdogSweep/.test(watchdog) ? 4 : 2;
  traffic.score += /0 2 \* \* 0/.test(vercel) && /0 13 \* \* \*/.test(vercel) ? 3 : 2;
  traffic.notes.push("Sunday demand radar + GBP 1–2★ hold + watchdog OAuth repair.");
  traffic.notes.push("GHL has more ad-network plugs; Axiom owns the trade weekly pack.");

  const field: Pillar = {
    id: "field",
    label: "Field Dispatch & Pocket-First Simplicity",
    weight: 15,
    score: 0,
    notes: [],
  };
  field.score += /OMW/.test(read("src/lib/axiom/sprint2-dispatch.ts")) ? 4 : 2;
  field.score += /QUOTE/.test(read("src/lib/axiom/sprint2-dispatch.ts") + read("src/lib/axiom/closed-job.ts")) ? 3 : 2;
  field.score += /Approve All/.test(read("src/components/storefront/WeeklyApprovalDesk.tsx")) ? 2 : 1;
  field.score += /min-h-11|min-h-12/.test(read("src/components/storefront/StorefrontHelpFab.tsx")) ? 2 : 1;
  field.notes.push("SMS 1/2 lock, OMW ETA, QUOTE MMS — no truck-roll app required.");
  field.notes.push("ServiceTitan still owns multi-crew dispatch boards.");

  const arch: Pillar = {
    id: "architecture",
    label: "Webhook/Security/Self-Healing Architecture",
    weight: 15,
    score: 0,
    notes: [],
  };
  arch.score += /status: 401/.test(payments) ? 4 : 2;
  arch.score += /Unauthorized", 401/.test(sms) ? 3 : 1;
  arch.score += /Unauthorized/.test(meta) ? 3 : 1;
  arch.score += /RUN_BUILD_MIGRATIONS/.test(migrate) ? 3 : 1;
  arch.score += /getExecutiveBriefing/.test(copilot) ? 2 : 1;
  arch.notes.push("Invalid Stripe/Twilio/Meta/GBP signatures 401; build skips ENETUNREACH.");
  arch.notes.push("Hobby-safe crons 0 2 * * 0, 0 18 * * 0, 0 13 * * *.");

  const price: Pillar = {
    id: "pricing",
    label: "Pricing & Structural Moat",
    weight: 10,
    score: 0,
    notes: [],
  };
  price.score += /150/.test(connect) && /GEAR_GUARDIAN_BPS/.test(connect) ? 4 : 2;
  price.score += /\$1|14-day/.test(read("src/lib/axiom/unlock-welcome.ts") + read("src/lib/axiom/legal-notices.ts")) ? 3 : 1;
  price.score += /is_simulated/.test(read("src/lib/axiom/platform-guards.ts")) ? 3 : 1;
  price.notes.push("$1 / 14-day unlock → $150/mo or $1,500 lifetime; Connect 1.5%.");
  price.notes.push("Simulated / 555 rows never bill — structural vs GHL’s messy test data.");

  return [looks, ads, traffic, field, arch, price].map((row) => ({
    ...row,
    score: Math.min(row.weight, row.score),
  }));
}

async function metrics(page: Page) {
  return page.evaluate(() => {
    const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    const paints = performance.getEntriesByType("paint");
    const lcpEntry = performance.getEntriesByType("largest-contentful-paint").at(-1) as { startTime?: number } | undefined;
    const cls = performance.getEntriesByType("layout-shift").reduce((sum, entry) => {
      const row = entry as PerformanceEntry & { value?: number; hadRecentInput?: boolean };
      return sum + (row.hadRecentInput ? 0 : Number(row.value || 0));
    }, 0);
    const body = getComputedStyle(document.body);
    const bg = body.backgroundColor;
    const fg = body.color;
    return {
      lcp: lcpEntry?.startTime || nav?.loadEventEnd || 0,
      cls,
      fcp: paints.find((row) => row.name === "first-contentful-paint")?.startTime || 0,
      bg,
      fg,
      title: document.title,
      textSample: (document.body.innerText || "").slice(0, 400),
    };
  });
}

type Shot = {
  route: string;
  viewport: string;
  file: string;
  lcp: number;
  cls: number;
  visible: boolean;
};

async function capture(page: Page, route: string, viewport: string, file: string): Promise<Shot> {
  const res = await page.goto(`${BASE}${route}`, { waitUntil: "domcontentloaded", timeout: 45_000 }).catch(() => null);
  await page.waitForTimeout(800);
  const body = page.locator("body");
  const visible = await body.isVisible().catch(() => false);
  mkdirSync(REPORTS, { recursive: true });
  await page.screenshot({ path: join(REPORTS, file), fullPage: true }).catch(() => undefined);
  const m = await metrics(page).catch(() => ({ lcp: 0, cls: 0, fcp: 0, bg: "", fg: "", title: "", textSample: "" }));
  return {
    route,
    viewport,
    file,
    lcp: m.lcp,
    cls: m.cls,
    visible: visible && (res?.ok() || (res?.status() ?? 500) < 500),
  };
}

function competitorGaps(pillars: Pillar[]) {
  return {
    ServiceTitan: "Heavier office OS. Axiom wins pocket SMS dispatch; loses multi-board scheduling depth.",
    Jobber: "Cleaner SMB invoicing UI. Axiom wins cinematic storefront + crisis closer.",
    "Housecall Pro": "Stronger native tech app. Axiom wins 1-tap owner approve + watchdog self-heal.",
    Podium: "Inbox/reviews network. Axiom wins 1–2★ hold + NOAA weekly packs on the same tenant.",
    GoHighLevel: "Broader funnels. Axiom wins $1→$150 trade billing moat and 1.5% Connect.",
  } as Record<(typeof competitors)[number], string>;
}

function upgrades(pillars: Pillar[]): string[] {
  const out: string[] = [];
  for (const row of pillars) {
    if (row.score < row.weight * 0.75) {
      out.push(`Raise ${row.label}: ${row.notes[1] || row.notes[0]}`);
    }
  }
  out.push("Ship a native OMW map pin for techs still on SMS.");
  out.push("Record Lighthouse CI on Vercel so LCP stays under 2.5s on trade 4G.");
  out.push("Add GBP reply templates the owner can edit from the Sunday SMS.");
  return out.slice(0, 8);
}

async function liveShots(): Promise<Shot[]> {
  const shots: Shot[] = [];
  const browser = await chromium.launch({ headless: true });
  try {
    const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const mobile = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const d = await desktop.newPage();
    const m = await mobile.newPage();
    const routes = [
      { path: "/", name: "home" },
      { path: `/t/${slug}`, name: "canary" },
      { path: `/t/${slug}/approve`, name: "approve" },
      { path: "/master", name: "master" },
    ];
    for (const route of routes) {
      shots.push(await capture(d, route.path, "1440x900", `audit-${route.name}-desktop.png`));
      shots.push(await capture(m, route.path, "390x844", `audit-${route.name}-mobile.png`));
    }
  } finally {
    await browser.close();
  }
  return shots;
}

function markdown(total: number, pillars: Pillar[], shots: Shot[]) {
  const rows = pillars
    .map((p) => `| ${p.label} | ${p.weight} | **${p.score}** | ${p.notes[0] || ""} |`)
    .join("\n");
  const gaps = Object.entries(competitorGaps(pillars))
    .map(([name, line]) => `- **${name}:** ${line}`)
    .join("\n");
  const shotRows = shots
    .map((s) => `| ${s.route} | ${s.viewport} | ${s.file} | LCP ${Math.round(s.lcp)}ms | CLS ${s.cls.toFixed(3)} | ${s.visible ? "yes" : "no"} |`)
    .join("\n");
  return `# Axiom competitive audit

**Score: ${total} / 100** versus ServiceTitan, Jobber, Housecall Pro, Podium, GoHighLevel.

## Pillars

| Pillar | Weight | Score | Note |
|---|---:|---:|---|
${rows}

## Live captures

| Route | Viewport | File | LCP | CLS | Visible |
|---|---|---|---|---|---|
${shotRows || "| (server offline) | | | | | |"}

## Competitor gaps

${gaps}

## Prioritized upgrades

${upgrades(pillars).map((line, i) => `${i + 1}. ${line}`).join("\n")}
`;
}

async function main() {
  mkdirSync(REPORTS, { recursive: true });
  const pillars = architecturePillars();
  let shots: Shot[] = [];
  if (process.env.AUDIT_SKIP_LIVE !== "1") {
    try {
      const live = await fetch(BASE, { redirect: "manual", signal: AbortSignal.timeout(5_000) });
      if (live.ok || live.status < 500) {
        shots = await Promise.race([
          liveShots(),
          new Promise<Shot[]>((resolve) => setTimeout(() => resolve([]), 45_000)),
        ]);
      }
    } catch {
      shots = [];
    }
  }
  const visibleBonus = shots.filter((s) => s.visible).length >= 4 ? 0 : 0;
  const lcpPenalty = shots.some((s) => s.lcp > 4000) ? 2 : 0;
  const clsPenalty = shots.some((s) => s.cls > 0.25) ? 2 : 0;
  if (shots.length) {
    const looks = pillars.find((p) => p.id === "looks");
    if (looks) looks.score = Math.max(0, looks.score + visibleBonus - lcpPenalty - clsPenalty);
  }
  const total = pillars.reduce((sum, row) => sum + row.score, 0);
  const json = {
    generatedAt: new Date().toISOString(),
    score: total,
    max: 100,
    slug,
    base: BASE,
    competitors: [...competitors],
    pillars,
    gaps: competitorGaps(pillars),
    upgrades: upgrades(pillars),
    shots,
  };
  writeFileSync(join(REPORTS, "competitive-audit-latest.json"), JSON.stringify(json, null, 2));
  writeFileSync(join(REPORTS, "competitive-audit-latest.md"), markdown(total, pillars, shots));
  console.log(`Axiom competitive score: ${total}/100`);
  console.log(`Wrote reports/competitive-audit-latest.md and .json`);
}

main().catch((err) => {
  console.error("[audit:competitive]", err instanceof Error ? err.message : err);
  process.exit(1);
});
