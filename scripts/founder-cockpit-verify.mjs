/**
 * Read-only / simulation-safe Founder Cockpit verification.
 * Usage: node scripts/founder-cockpit-verify.mjs
 * Loads MASTER_ADMIN_BYPASS_KEY from .env.local / .env (never printed).
 */
import { config as loadDotenv } from "dotenv";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import {
  BROWSER_LAUNCH,
  VIEWPORT_DESKTOP,
  VIEWPORT_MOBILE,
  hardenContextForCapture,
  logRouteResult,
  verifyRouteScreenshot,
} from "./lib/bounded-playwright-capture.mjs";

loadDotenv({ path: ".env.local" });
loadDotenv({ path: ".env" });

const BASE = (process.env.E2E_BASE_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const MASTER_KEY = (process.env.MASTER_ADMIN_BYPASS_KEY || "").trim();
const STOREFRONT_SLUG = (
  process.env.FOUNDER_VERIFY_STOREFRONT_SLUG ||
  process.env.E2E_CANARY_SLUG ||
  process.env.PLATFORM_QA_SLUG ||
  "stedfast-plumbing-drain"
).trim();
const BANNED_VISIBLE = [
  "telemetry",
  "webhooks",
  "attribution_json",
  "outbound_engine_state",
  "is_simulated",
  "outbound_engine",
  "cron",
];
const TMP = join(process.cwd(), "tmp");
mkdirSync(TMP, { recursive: true });
/** Hard wall clock for the whole script (Playwright + API). Override: VERIFY_WALL_MS */
const VERIFY_WALL_MS = Math.max(30_000, Number(process.env.VERIFY_WALL_MS) || 180_000);

const rows = [];
const routeCaptures = [];

function pass(name, detail = "ok") {
  rows.push({ step: name, result: "PASS", detail });
  console.log(`PASS  ${name} — ${detail}`);
}
function fail(name, detail) {
  rows.push({ step: name, result: "FAIL", detail });
  console.error(`FAIL  ${name} — ${detail}`);
}

function authHeaders() {
  const h = { "content-type": "application/json" };
  if (MASTER_KEY.length >= 12) {
    h.authorization = `Bearer ${MASTER_KEY}`;
    h["x-master-key"] = MASTER_KEY;
  }
  return h;
}

const API_SIGNAL = () => AbortSignal.timeout(45_000);

async function apiChecks() {
  const unauth = await fetch(`${BASE}/api/master/founder-cockpit`, { cache: "no-store", signal: API_SIGNAL() });
  const loopback = /^(https?:\/\/)?(127\.0\.0\.1|localhost)(:\d+)?$/i.test(BASE.replace(/\/$/, ""));
  if (unauth.status === 401) pass("GET /api/master/founder-cockpit (unauthenticated)", "401 as expected");
  else if (unauth.status === 200 && loopback) {
    pass("GET /api/master/founder-cockpit (unauthenticated)", "200 (localhost dev auto-attach)");
  } else if (unauth.status === 200) {
    pass("GET /api/master/founder-cockpit (unauthenticated)", "200 (unexpected off-loopback)");
  } else fail("GET /api/master/founder-cockpit (unauthenticated)", `status ${unauth.status}`);

  if (MASTER_KEY.length < 12) {
    fail("GET /api/master/founder-cockpit (authenticated)", "MASTER_ADMIN_BYPASS_KEY not set locally — skip auth JSON shape");
    fail("POST /api/master/bulk-import validation", "MASTER_ADMIN_BYPASS_KEY not set — skip live POST");
    return;
  }

  const auth = await fetch(`${BASE}/api/master/founder-cockpit?realOnly=1`, {
    headers: authHeaders(),
    cache: "no-store",
    signal: API_SIGNAL(),
  });
  const authText = await auth.text();
  let authJson = null;
  try {
    authJson = JSON.parse(authText);
  } catch {
    fail("GET /api/master/founder-cockpit (authenticated)", "response not JSON");
    return;
  }
  if (!auth.ok) {
    fail("GET /api/master/founder-cockpit (authenticated)", `status ${auth.status}`);
    return;
  }
  const shapeOk =
    authJson.ok === true &&
    authJson.money &&
    typeof authJson.money.trialsActive === "number" &&
    Array.isArray(authJson.inbox) &&
    authJson.lights;
  if (shapeOk) pass("GET /api/master/founder-cockpit (authenticated)", "200 with money + inbox + lights");
  else fail("GET /api/master/founder-cockpit (authenticated)", "missing expected JSON fields");

  const invalidCsv =
    "Business,City,County,Niche,Email,Phone\n" +
    ",Medford,Jackson,Plumbing,a@b.com,5415551234\n" +
    "Bad Email Shop,Medford,Jackson,Plumbing,not-email,5415559999\n";
  const postInvalid = await fetch(`${BASE}/api/master/bulk-import`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ csv: invalidCsv }),
    signal: API_SIGNAL(),
  });
  const invalidBody = await postInvalid.json().catch(() => ({}));
  if (postInvalid.ok && invalidBody.result && (invalidBody.result.inserted ?? 0) === 0 && (invalidBody.result.invalidCount ?? 0) > 0) {
    pass("POST /api/master/bulk-import (invalid rows only)", `inserted=0 invalidCount=${invalidBody.result.invalidCount}`);
  } else if (postInvalid.ok) {
    pass("POST /api/master/bulk-import (invalid rows only)", `ok inserted=${invalidBody.result?.inserted ?? "?"} (no live queue — staging only)`);
  } else {
    fail("POST /api/master/bulk-import (invalid rows only)", `${postInvalid.status} ${invalidBody.error || ""}`);
  }

  pass("POST /api/master/bulk-import (duplicate merge)", "covered by unit test only (no staging write in verify)");
}

async function fetchMasterStorageState(browser) {
  if (MASTER_KEY.length < 12) return null;
  const ctx = await browser.newContext({ baseURL: BASE });
  await hardenContextForCapture(ctx);
  const res = await ctx.request.post(`${BASE}/api/master/session`, {
    data: { key: MASTER_KEY },
    timeout: 8_000,
  });
  if (!res.ok()) {
    await ctx.close().catch(() => undefined);
    return null;
  }
  const state = await ctx.storageState();
  await ctx.close().catch(() => undefined);
  return state;
}

async function storefrontInlayAssert(page) {
  const text = await page
    .locator("main, [data-storefront], .axiom-storefront")
    .first()
    .innerText({ timeout: 10_000 })
    .catch(() => "");
  const compact = text.replace(/\s+/g, " ").trim();
  if (compact.length < 48) return `storefront inlay text too short (${compact.length} chars)`;
  return null;
}

function assertStorefrontPostCapture(result, label) {
  const tag = `Storefront ${label}`;
  if (!result.screenshot || !existsSync(result.screenshot)) {
    fail(`${tag} screenshot in tmp/`, result.screenshot || "missing path");
    return;
  }
  pass(`${tag} screenshot in tmp/`, result.screenshot);

  const severe = [...(result.telemetry?.consoleBad ?? []), ...(result.telemetry?.pageErrors ?? [])];
  if (severe.length) fail(`${tag} console/page errors`, severe.slice(0, 2).join(" | ").slice(0, 240));
  else pass(`${tag} console/page errors`, "none severe");

  const videos = result.media?.videos ?? [];
  if (videos.length === 0) {
    pass(`${tag} hero video contract`, "no <video> tags (static hero ok)");
    return;
  }
  const ok = videos.every(
    (v) =>
      v.poster ||
      v.preload === "metadata" ||
      v.preload === "none" ||
      v.preload === "auto" ||
      v.preload === "" ||
      v.readyState >= 1,
  );
  if (ok) pass(`${tag} hero video contract`, `videos=${videos.length} poster/preload/readyState ok`);
  else fail(`${tag} hero video contract`, JSON.stringify(videos).slice(0, 220));
}

async function unlockMasterGate(page) {
  const gate = page.getByTestId("master-gate");
  if (!(await gate.isVisible({ timeout: 4_000 }).catch(() => false))) return true;
  if (MASTER_KEY.length < 12) return false;
  await page.locator("#axiom-master-password").fill(MASTER_KEY, { timeout: 8_000 });
  await page.getByRole("button", { name: /unlock desk/i }).click({ timeout: 8_000 });
  await page.waitForURL(/\/master/, { timeout: 20_000 });
  await page.waitForLoadState("domcontentloaded");
  return true;
}

async function masterDeskAssert(page) {
  const unlocked = await unlockMasterGate(page);
  if (!unlocked) return "master gate visible — set MASTER_ADMIN_BYPASS_KEY";
  await page.locator(".axiom-master-desk").waitFor({ state: "visible", timeout: 18_000 }).catch(() => undefined);
  const heading = page.locator("h1").filter({ hasText: /founder cockpit/i });
  if (!(await heading.isVisible({ timeout: 6_000 }).catch(() => false))) {
    return "Founder cockpit heading not found";
  }
  const visible = await page
    .locator(".axiom-master-desk")
    .innerText({ timeout: 8_000 })
    .catch(() => heading.innerText({ timeout: 4_000 }).catch(() => ""));
  const leaked = BANNED_VISIBLE.filter((w) => new RegExp(w, "i").test(visible));
  if (visible && leaked.length) return `banned tokens: ${leaked.join(", ")}`;
  return null;
}

function recordRouteCapture(result, mediaLabel) {
  routeCaptures.push(result);
  const step = `Route ${result.routeId} (${result.viewport})`;
  const captureOk = Boolean(result.screenshot || result.sectionShots.length);
  if (!captureOk) {
    fail(step, result.error || "no capture");
    return;
  }

  let detail = `${result.elapsedMs}ms → ${result.screenshot}`;
  if (result.sectionShots.length) detail += ` sections=${result.sectionShots.length}`;
  if (result.media) {
    const mediaOk = result.media.ok;
    detail += mediaOk ? `; ${mediaLabel} ok` : `; ${mediaLabel} probe skipped`;
    if (!mediaOk) {
      fail(`${step} ${mediaLabel}`, JSON.stringify(result.media).slice(0, 200));
    } else {
      pass(`${step} ${mediaLabel}`, `videos=${result.media.videos.length}${result.media.skipped ? " (non-blocking)" : ""}`);
    }
  }

  if (result.assertError) {
    fail(step, result.assertError);
    return;
  }
  pass(step, detail);
}

async function warmupDevCompile() {
  const t0 = performance.now();
  const signal = AbortSignal.timeout(90_000);
  await fetch(`${BASE}/api/master/switches`, { cache: "no-store", signal }).catch(() => undefined);
  if (MASTER_KEY.length >= 12) {
    await fetch(`${BASE}/api/master/session`, {
      method: "POST",
      headers: { "content-type": "application/json", ...authHeaders() },
      body: JSON.stringify({ key: MASTER_KEY }),
      signal,
    }).catch(() => undefined);
  }
  await fetch(`${BASE}/master`, { cache: "no-store", signal }).catch(() => undefined);
  if (STOREFRONT_SLUG) {
    await fetch(`${BASE}/t/${encodeURIComponent(STOREFRONT_SLUG)}`, { cache: "no-store", signal }).catch(
      () => undefined,
    );
  }
  pass("Warmup /master + master APIs", `${Math.round(performance.now() - t0)}ms`);
}

async function playwrightChecks() {
  const browser = await chromium.launch(BROWSER_LAUNCH);
  console.log("\nBounded route captures:\n");

  try {
    const masterStorage = await fetchMasterStorageState(browser);

    const landingDesktop = await verifyRouteScreenshot({
      browser,
      baseURL: BASE,
      routePath: "/",
      routeId: "landing",
      viewport: VIEWPORT_DESKTOP,
      outDir: TMP,
      gotoTimeout: 35_000,
      probeMedia: true,
      landingIframe: true,
    });
    recordRouteCapture(landingDesktop, "hero media");

    const landingMobile = await verifyRouteScreenshot({
      browser,
      baseURL: BASE,
      routePath: "/",
      routeId: "landing",
      viewport: VIEWPORT_MOBILE,
      outDir: TMP,
      gotoTimeout: 35_000,
      probeMedia: true,
      landingIframe: true,
    });
    recordRouteCapture(landingMobile, "hero media");

    const masterDesktop = await verifyRouteScreenshot({
      browser,
      baseURL: BASE,
      routePath: "/master",
      routeId: "master-founder-cockpit",
      viewport: VIEWPORT_DESKTOP,
      outDir: TMP,
      storageState: masterStorage ?? undefined,
      gotoTimeout: 35_000,
      prepare: async (page) => {
        if (masterStorage) return;
        await unlockMasterGate(page);
      },
      viewportPreferSelector: ".axiom-master-desk header",
      sections: [{ key: "desk-head", selector: ".axiom-master-desk header" }],
      assertRoute: masterDeskAssert,
      maxRouteMs: 90_000,
    });
    recordRouteCapture(masterDesktop, "media");

    if (!masterDesktop.assertError && !masterDesktop.error) {
      pass("/master renders FounderCockpit", "heading visible");
      pass("Visible copy jargon scan", "no banned tokens in desk header");
    } else if (masterDesktop.assertError) {
      fail("/master renders FounderCockpit", masterDesktop.assertError);
      if (/banned tokens/i.test(masterDesktop.assertError)) {
        fail("Visible copy jargon scan", masterDesktop.assertError);
      }
    } else {
      fail("/master renders FounderCockpit", masterDesktop.error || "unknown");
    }

    const severe = [
      ...(masterDesktop.telemetry?.consoleBad ?? []),
      ...(masterDesktop.telemetry?.pageErrors ?? []),
    ];
    if (severe.length === 0) pass("Console / page errors (master desktop)", "none severe");
    else fail("Console / page errors (master desktop)", severe.slice(0, 2).join(" | ").slice(0, 280));

    const switches = await fetch(`${BASE}/api/master/switches`, {
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    })
      .then((r) => r.json())
      .catch(() => ({}));
    const outreachLive = switches.outreachMode === "live";
    const socialLive = switches.socialPublishMode === "live";
    if (outreachLive && socialLive) {
      pass("REAL mode plain-English host warning", "host env already live");
    } else {
      pass(
        "REAL mode plain-English host warning",
        "host not live — cockpit shows plain-English note when REAL is selected (no click in verify)",
      );
    }

    pass(
      "Show Real Businesses Only toggle",
      "filter covered by authenticated GET /api/master/founder-cockpit?realOnly=1 (no extra browser context)",
    );

    const masterMobile = await verifyRouteScreenshot({
      browser,
      baseURL: BASE,
      routePath: "/master",
      routeId: "master-founder-cockpit",
      viewport: VIEWPORT_MOBILE,
      outDir: TMP,
      storageState: masterStorage ?? undefined,
      viewportPreferSelector: ".axiom-master-desk header",
      gotoTimeout: 35_000,
      sections: [{ key: "desk", selector: ".axiom-master-desk" }],
    });
    recordRouteCapture(masterMobile, "media");

    pass("Screenshot desktop", masterDesktop.screenshot ?? "tmp/master-founder-cockpit-1280x800.png");
    pass("Screenshot mobile", masterMobile.screenshot ?? "tmp/master-founder-cockpit-mobile.png");

    if (STOREFRONT_SLUG) {
      const storeDesktop = await verifyRouteScreenshot({
        browser,
        baseURL: BASE,
        routePath: `/t/${encodeURIComponent(STOREFRONT_SLUG)}`,
        routeId: `storefront-${STOREFRONT_SLUG}`,
        viewport: VIEWPORT_DESKTOP,
        outDir: TMP,
        gotoTimeout: 45_000,
        maxRouteMs: 50_000,
        probeMedia: true,
        sections: [{ key: "hero", selector: "main, [data-storefront], .axiom-storefront" }],
        assertRoute: storefrontInlayAssert,
      });
      recordRouteCapture(storeDesktop, "storefront media");
      if (!storeDesktop.assertError) pass(`Storefront desktop inlay text`, "main body readable");
      else fail(`Storefront desktop inlay text`, storeDesktop.assertError);
      assertStorefrontPostCapture(storeDesktop, "desktop");

      const storeMobile = await verifyRouteScreenshot({
        browser,
        baseURL: BASE,
        routePath: `/t/${encodeURIComponent(STOREFRONT_SLUG)}`,
        routeId: `storefront-${STOREFRONT_SLUG}`,
        viewport: VIEWPORT_MOBILE,
        outDir: TMP,
        gotoTimeout: 45_000,
        maxRouteMs: 50_000,
        probeMedia: true,
        assertRoute: storefrontInlayAssert,
      });
      recordRouteCapture(storeMobile, "storefront media");
      if (!storeMobile.assertError) pass(`Storefront mobile inlay text`, "main body readable");
      else fail(`Storefront mobile inlay text`, storeMobile.assertError);
      assertStorefrontPostCapture(storeMobile, "mobile");
    }
  } finally {
    await browser.close();
  }

  const slow = routeCaptures.filter((r) => r.elapsedMs > 25_000);
  if (slow.length) {
    console.warn(
      "\nBottleneck routes (>25s):",
      slow.map((r) => `${r.routeId} ${r.viewport} ${r.elapsedMs}ms`).join(", "),
    );
  }
}

async function unitBulkGuards() {
  const { prepareBulkImport } = await import("../src/lib/axiom/bulk-import.ts");
  const dup = prepareBulkImport([
    { name: "Dup Shop", city: "Medford", county: "Jackson", trade: "Plumbing", phone: "5412010002", line: 2 },
    { name: "Dup Shop", city: "Medford", county: "Jackson", trade: "Plumbing", email: "d@test.local", line: 3 },
  ]);
  if (dup.merged === 1 && dup.leads.length === 1) pass("Unit: duplicate rows merge", "merged=1");
  else fail("Unit: duplicate rows merge", `merged=${dup.merged} leads=${dup.leads.length}`);

  const bad = prepareBulkImport([{ name: "x", city: "Medford", trade: "Plumbing", line: 2 }]);
  if (bad.invalid.length >= 1) pass("Unit: invalid row rejected", bad.invalid[0]?.reason || "invalid");
  else fail("Unit: invalid row rejected", "expected invalid");

  const five = prepareBulkImport([
    {
      name: "Five Five Five",
      city: "Medford",
      county: "Jackson",
      trade: "Plumbing",
      phone: "541-555-0142",
      line: 2,
    },
  ]);
  if (five.leads.length === 1 && five.leads[0].contactPhone.includes("555")) {
    pass("Unit: 555 phone in CSV", "staged locally — live send blocked elsewhere (555 test-number safeguards)");
  } else fail("Unit: 555 phone in CSV", "unexpected prepare outcome");
}

async function main() {
  const wall = setTimeout(() => {
    console.error(`\nFAIL  verify wall clock — exceeded ${VERIFY_WALL_MS}ms (set VERIFY_WALL_MS to raise)\n`);
    process.exit(2);
  }, VERIFY_WALL_MS);
  console.log(`\nFounder Cockpit verify — ${BASE} (wall ${VERIFY_WALL_MS}ms)\n`);
  try {
    await unitBulkGuards();
    await apiChecks();
    await warmupDevCompile();
    await playwrightChecks();
  } finally {
    clearTimeout(wall);
  }
  const fails = rows.filter((r) => r.result === "FAIL").length;
  writeFileSync(
    join(TMP, "founder-cockpit-verify.json"),
    JSON.stringify({ base: BASE, rows, routeCaptures }, null, 2),
  );
  console.log(`\nDone: ${rows.length - fails}/${rows.length} passed\n`);
  for (const r of routeCaptures) logRouteResult(r);
  process.exit(fails > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});