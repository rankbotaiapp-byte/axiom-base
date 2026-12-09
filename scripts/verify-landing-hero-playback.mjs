/**
 * Headless smoke: active carousel + bg hero videos reach playing state.
 * Usage: node scripts/verify-landing-hero-playback.mjs [baseUrl]
 */
import { chromium } from "playwright";

const base = (process.argv[2] || process.env.VERIFY_BASE_URL || "http://localhost:3000").replace(
  /\/$/,
  "",
);

async function assertPlaying(page, label) {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto(label.url, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await page.waitForTimeout(3500);

  const sample = await page.evaluate(() => {
    const doc = document;
    const pick = (root) => {
      const phone = root.querySelector(".ph.front .ph-loop");
      const bg = root.querySelector("#heroBgVid");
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
    };
  if (doc.querySelector("iframe[title='AXIOM']")) {
      const iframe = doc.querySelector("iframe[title='AXIOM']");
      return pick(iframe?.contentDocument || doc);
    }
    return pick(doc);
  });

  const ok = (v) => v && v.readyState >= 2 && v.paused === false && v.currentTime > 0;
  if (!ok(sample.phone) || !ok(sample.bg)) {
    console.error(`FAIL ${label.name}`, JSON.stringify(sample, null, 2));
    process.exitCode = 1;
    return;
  }
  console.log(`OK ${label.name}`, sample);
}

const browser = await chromium.launch();
const page = await browser.newPage();
try {
  await assertPlaying(page, { name: "root", url: `${base}/` });
  await assertPlaying(page, { name: "fishing", url: `${base}/?niche=fishing` });
} finally {
  await browser.close();
}

if (process.exitCode) process.exit(process.exitCode);