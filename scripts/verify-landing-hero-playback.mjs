/**
 * Headless smoke: active carousel + bg hero videos reach playing state.
 * Usage: node scripts/verify-landing-hero-playback.mjs [baseUrl]
 */
import { chromium } from "playwright";

const CAROUSEL_MP4 = [
  "barber-default-hero-animation.mp4",
  "tattoo-shop-default-hero.mp4",
  "electrical-hero-animation.mp4",
  "axio-plumber-hero.mp4",
  "hvac-default-hero-anmation.mp4",
  "auto-mechanic-default-hero.mp4",
  "beauty-salon-default-hero.mp4",
  "fishing-default-hero.mp4",
  "hunting-guide-default.mp4",
];

const base = (process.argv[2] || process.env.VERIFY_BASE_URL || "http://localhost:3000").replace(
  /\/$/,
  "",
);

async function assertCarouselMediaDeployed(origin) {
  const missing = [];
  for (const file of CAROUSEL_MP4) {
    const res = await fetch(`${origin}/media/${file}`, { method: "HEAD" });
    if (!res.ok) missing.push(`${file} (${res.status})`);
  }
  if (missing.length) {
    console.error(`FAIL media HEAD ${origin}`, missing.join(", "));
    process.exitCode = 1;
    return false;
  }
  console.log(`OK media HEAD ${origin} (${CAROUSEL_MP4.length} loops)`);
  return true;
}

async function resolveLandingDocument(page) {
  const iframe = page.locator('iframe[title="AXIOM"]');
  if ((await iframe.count()) > 0) {
    await iframe.first().waitFor({ state: "attached", timeout: 60_000 });
    const handle = await iframe.first().elementHandle();
    const frame = handle ? await handle.contentFrame() : null;
    if (frame) {
      await frame.waitForFunction(() => document.querySelector("#heroBgVid"), null, {
        timeout: 60_000,
      });
      return frame;
    }
  }
  await page.waitForFunction(() => document.querySelector("#heroBgVid"), null, {
    timeout: 60_000,
  });
  return page;
}

async function assertPlaying(page, label) {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto(label.url, { waitUntil: "domcontentloaded", timeout: 60_000 });
  const landing = await resolveLandingDocument(page);
  await landing.waitForTimeout(3500);
  const sample = await landing.evaluate(() => {
    const phone = document.querySelector(".ph.front .ph-loop");
    const bg = document.querySelector("#heroBgVid");
    const info = (v) =>
      v
        ? {
            readyState: v.readyState,
            paused: v.paused,
            currentTime: v.currentTime,
            src: v.currentSrc || v.getAttribute("src"),
          }
        : null;
    return { phone: info(phone), bg: info(bg) };
  });

  const ok = (v) => v && v.readyState >= 2 && v.paused === false && v.currentTime > 0;
  if (!ok(sample.phone) || !ok(sample.bg)) {
    console.error(`FAIL ${label.name}`, JSON.stringify(sample, null, 2));
    process.exitCode = 1;
    return;
  }
  console.log(`OK ${label.name}`, sample);
}

const mediaOk = await assertCarouselMediaDeployed(base);
const browser = await chromium.launch();
const page = await browser.newPage();
try {
  if (mediaOk) {
    await assertPlaying(page, { name: "root", url: `${base}/` });
    await assertPlaying(page, { name: "fishing", url: `${base}/?niche=fishing` });
  }
} finally {
  await browser.close();
}

if (process.exitCode) process.exit(process.exitCode);