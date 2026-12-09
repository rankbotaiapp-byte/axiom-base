import { existsSync } from "node:fs";
import { join } from "node:path";
import type { BrowserContext, Page } from "playwright";
import {
  applyClaimUrl,
  outreachPresentationForVisualMode,
} from "../src/lib/axiom/outreach-desk.ts";
import { renderOutreachMessage } from "../src/lib/axiom/funnel.ts";
import { renderTouch, withTrickleTracking } from "../src/lib/axiom/outreach-live-optimizer.ts";
import {
  ensureAllStorefrontSeeds,
  mediaAssetsForNiche,
  organicHomePathForNiche,
  outreachFullUrl,
  outreachPreviewPathForNiche,
  storefrontPathForNiche,
  UX_AUDIT_NICHES,
  type UxAuditNiche,
} from "./ux-audit-niches.ts";

export type StepResult = { step: string; ok: boolean; detail: string };
export type NicheResult = { id: string; steps: StepResult[]; ok: boolean };

const LANDING_FRAME = "AXIOM";

function step(name: string, ok: boolean, detail: string): StepResult {
  return { step: name, ok, detail };
}

function staticTouchAndEmail(base: string, niche: UxAuditNiche): StepResult[] {
  const previewUrl = outreachFullUrl(base, niche);
  const presentation = outreachPresentationForVisualMode("custom_hero");
  const deskSms = renderOutreachMessage(applyClaimUrl(presentation.sms, previewUrl), {
    business: niche.businessName,
    url: previewUrl,
    city: "Medford",
    county: "Jackson",
    owner: niche.businessName,
  });
  const trickleSms = renderTouch("b", 1, "sms", { businessName: niche.businessName }, withTrickleTracking(previewUrl, "b")).body;
  const emailBody = renderOutreachMessage(applyClaimUrl(presentation.emailBody, previewUrl), {
    business: niche.businessName,
    url: previewUrl,
    city: "Medford",
    county: "Jackson",
    owner: niche.businessName,
  });

  const steps: StepResult[] = [];
  const lowerDesk = deskSms.toLowerCase();
  const lowerTrickle = trickleSms.toLowerCase();
  const lowerEmail = emailBody.toLowerCase();

  steps.push(
    step(
      "touch-1 SMS names business",
      lowerTrickle.includes(niche.businessName.toLowerCase()),
      niche.businessName,
    ),
  );
  steps.push(
    step(
      "touch-1 SMS has preview URL",
      trickleSms.includes(previewUrl.split("?")[0]!) || trickleSms.includes("/t/") || trickleSms.includes("/?"),
      previewUrl,
    ),
  );
  steps.push(
    step(
      "email names business",
      lowerEmail.includes(niche.businessName.toLowerCase()),
      "desk email body",
    ),
  );

  const avoid = niche.id === "plumbing" ? [] : niche.avoidWhenNotPlumbing;
  const combined = `${lowerDesk} ${lowerTrickle} ${lowerEmail}`;
  const bad = avoid.find((phrase) => combined.includes(phrase));
  steps.push(
    step(
      "outreach copy not plumbing-hardcoded",
      !bad,
      bad ? `found "${bad}"` : "ok",
    ),
  );

  return steps;
}

function staticMedia(root: string, niche: UxAuditNiche): StepResult[] {
  const { posterUrl, videoUrl } = mediaAssetsForNiche(niche);
  const posterOk = posterUrl ? existsSync(join(root, "public", posterUrl.replace(/^\//, ""))) : true;
  const videoOk = videoUrl ? existsSync(join(root, "public", videoUrl.replace(/^\//, ""))) : true;
  return [
    step("hero poster on disk", posterOk, posterUrl || "(none)"),
    step("hero loop on disk", videoOk, videoUrl || "(none)"),
    step(
      "landing preview path",
      outreachPreviewPathForNiche(niche).length > 1,
      outreachPreviewPathForNiche(niche),
    ),
  ];
}

async function waitLanding(page: Page, carousel: boolean): Promise<void> {
  if (carousel) {
    await page.waitForSelector(`[data-ux-audit="landing-critical"] h1`, { timeout: 25_000 });
    await page.locator('[data-ux-audit="landing-thumb-cta"]').waitFor({ state: "attached", timeout: 25_000 });
    const landing = page.frameLocator(`iframe[title="${LANDING_FRAME}"]`);
    await landing
      .locator("#showcaseHeadline, #heroH1, .ph.front .ph-loop")
      .first()
      .waitFor({ state: "visible", timeout: 30_000 });
  } else {
    await page.locator("h1").first().waitFor({ state: "visible", timeout: 25_000 });
  }
  await page.waitForLoadState("load", { timeout: 8_000 }).catch(() => undefined);
}

async function collectMediaFailures(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const bad: string[] = [];
    for (const el of document.querySelectorAll("img,video,source")) {
      const node = el as HTMLImageElement | HTMLVideoElement | HTMLSourceElement;
      const src =
        (node as HTMLImageElement).src ||
        (node as HTMLSourceElement).src ||
        (node as HTMLVideoElement).currentSrc ||
        "";
      if (src && (src.includes("404") || src.endsWith("/undefined"))) bad.push(src);
    }
    return bad;
  });
}

function dollarCtas(copy: { ctas: string[] }): string[] {
  return copy.ctas.filter((cta) => /\$1|claim.*\$1|unlock/i.test(cta));
}

type ExtractedCopy = {
  headlines: string[];
  ctas: string[];
  pricing: string[];
  readingOrder: string[];
};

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
  ).slice(0, 24);
  const readingOrder = uniq(
    Array.from(document.querySelectorAll("h1,h2,h3,p,li,button,a,[role='button']"))
      .filter(isVisible)
      .map((el) => clean(el.textContent || ""))
      .filter((text) => text.length > 0),
  ).slice(0, 40);
  const pricing = readingOrder.filter((line) => /\\$\\d/.test(line) || /\\/mo\\b/i.test(line) || /14-?day/i.test(line));
  return { headlines, ctas, pricing, readingOrder };
})()`;

async function extractCopy(page: Page, mergeLandingIframe: boolean): Promise<ExtractedCopy> {
  let merged: ExtractedCopy = { headlines: [], ctas: [], pricing: [], readingOrder: [] };
  try {
    merged = await page.evaluate(EXTRACT_COPY_SCRIPT);
  } catch {
    // navigation
  }
  if (!mergeLandingIframe) return merged;
  const iframe = page.frames().find((row) => row.url().includes("/landing-v2.html"));
  if (!iframe) return merged;
  try {
    const inner = (await Promise.race([
      iframe.evaluate(EXTRACT_COPY_SCRIPT),
      new Promise<never>((_, reject) => {
        setTimeout(() => reject(new Error("iframe copy timeout")), 8_000);
      }),
    ])) as ExtractedCopy;
    const uniq = (rows: string[]) => [...new Set(rows)];
    merged = {
      headlines: uniq([...merged.headlines, ...inner.headlines]),
      ctas: uniq([...merged.ctas, ...inner.ctas]),
      pricing: uniq([...merged.pricing, ...inner.pricing]),
      readingOrder: uniq([...merged.readingOrder, ...inner.readingOrder]),
    };
  } catch {
    // ignore detached / slow iframe
  }
  return merged;
}

export async function auditNicheOnPage(
  page: Page,
  base: string,
  root: string,
  niche: UxAuditNiche,
): Promise<NicheResult> {
  const steps: StepResult[] = [
    ...staticMedia(root, niche).map((row) => ({
      ...row,
      step: `static · ${row.step}`,
    })),
    ...staticTouchAndEmail(base, niche).map((row) => ({
      ...row,
      step: `static · ${row.step}`,
    })),
  ];

  const badResponses: string[] = [];
  const onResponse = (res: { url: () => string; status: () => number }) => {
    const url = res.url();
    if (res.status() >= 400 && /\.(mp4|png|jpe?g|webp|svg)(\?|$)/i.test(url)) {
      badResponses.push(`${res.status()} ${url}`);
    }
  };
  page.on("response", onResponse);

  const outreachPath = outreachPreviewPathForNiche(niche);
  const carouselLanding = outreachPath.startsWith("/?");

  try {
    const outreachRes = await page.goto(`${base}${outreachPath}`, { waitUntil: "domcontentloaded", timeout: 60_000 });
    await waitLanding(page, carouselLanding);
    const outreachCopy = await extractCopy(page, carouselLanding);
    const avoidHit = niche.avoidWhenNotPlumbing.find((phrase) =>
      outreachCopy.readingOrder.join(" ").toLowerCase().includes(phrase),
    );
    steps.push(
      step(
        "outreach landing HTTP",
        Boolean(outreachRes?.ok()),
        String(outreachRes?.status() ?? 0),
      ),
    );
    steps.push(
      step(
        "outreach hero trade copy",
        !avoidHit,
        avoidHit ? `plumbing leak: "${avoidHit}"` : outreachCopy.headlines[0] ?? "(no h1)",
      ),
    );
    if (carouselLanding) {
      const dollars = dollarCtas(outreachCopy);
      steps.push(
        step(
          "outreach single thumb $1 CTA",
          dollars.length <= 1,
          dollars.join(" | ") || "(none)",
        ),
      );
    } else {
      steps.push(
        step(
          "outreach storefront unlock CTA",
          outreachCopy.ctas.some((c) => /unlock|\$1|book|dispatch/i.test(c)),
          outreachCopy.ctas.slice(0, 4).join(" | "),
        ),
      );
    }
  } catch (err) {
    steps.push(step("outreach landing", false, err instanceof Error ? err.message : String(err)));
  }

  try {
    const storePath = storefrontPathForNiche(niche);
    const storeRes = await page.goto(`${base}${storePath}`, { waitUntil: "domcontentloaded", timeout: 60_000 });
    await page.locator("h1").first().waitFor({ state: "visible", timeout: 25_000 });
    const storeCopy = await extractCopy(page, false);
    const populated =
      !storeCopy.readingOrder.some((line) => /page not found/i.test(line)) &&
      (storeCopy.headlines.length > 0 || storeCopy.ctas.some((c) => /book|dispatch|help/i.test(c)));
    steps.push(step("storefront HTTP", Boolean(storeRes?.ok()), String(storeRes?.status() ?? 0)));
    steps.push(step("storefront populated", populated, storeCopy.headlines.slice(0, 2).join(" · ") || "empty"));
  } catch (err) {
    steps.push(step("storefront", false, err instanceof Error ? err.message : String(err)));
  }

  try {
    const organicPath = organicHomePathForNiche(niche);
    await page.goto(`${base}${organicPath}`, { waitUntil: "domcontentloaded", timeout: 60_000 });
    await waitLanding(page, true);
    const organicCopy = await extractCopy(page, true);
    const avoidOrganic = niche.avoidWhenNotPlumbing.find((phrase) =>
      organicCopy.readingOrder.join(" ").toLowerCase().includes(phrase),
    );
    steps.push(
      step(
        "organic trade hero",
        !avoidOrganic,
        avoidOrganic ? `plumbing leak: "${avoidOrganic}"` : organicCopy.headlines[0] ?? "",
      ),
    );
    const thumb = page.locator('[data-ux-audit="landing-thumb-cta"]');
    await thumb.scrollIntoViewIfNeeded();
    await thumb.click({ timeout: 20_000, force: true });
    let url = page.isClosed() ? "" : page.url();
    for (let tick = 0; tick < 40 && !page.isClosed(); tick += 1) {
      url = page.url();
      if (/checkout\.stripe\.com/i.test(url)) break;
      await page.waitForTimeout(500);
    }
    let sheetOpen = false;
    if (!page.isClosed()) {
      const landing = page.frameLocator(`iframe[title="${LANDING_FRAME}"]`);
      sheetOpen = (await landing.locator("#sheet.on").count()) > 0;
      url = page.url();
    }
    const checkout = /checkout\.stripe\.com/i.test(url) || sheetOpen;
    steps.push(step("organic $1 checkout opens", checkout, url.slice(0, 96)));
  } catch (err) {
    steps.push(step("organic $1 flow", false, err instanceof Error ? err.message : String(err)));
  }

  page.off("response", onResponse);
  steps.push(
    step(
      "no hero media 404s",
      badResponses.length === 0,
      badResponses.slice(0, 3).join("; ") || "ok",
    ),
  );

  const ok = steps.every((row) => row.ok);
  return { id: niche.id, steps, ok };
}

export function renderNicheMatrix(results: NicheResult[]): string {
  const header = "| Niche | Result | Failed steps |";
  const sep = "| --- | --- | --- |";
  const rows = results.map((row) => {
    const failed = row.steps.filter((s) => !s.ok).map((s) => `${s.step}: ${s.detail}`).join("<br>") || "—";
    return `| ${row.id} | ${row.ok ? "**PASS**" : "**FAIL**"} | ${failed} |`;
  });
  return [header, sep, ...rows].join("\n");
}

export async function runAllNicheAudits(
  root: string,
  base: string,
  context: BrowserContext,
  onResult?: (result: NicheResult) => void,
): Promise<NicheResult[]> {
  ensureAllStorefrontSeeds(root);
  await context.route("**/api/stripe/checkout", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ url: "https://checkout.stripe.com/c/pay/audit-ux-test" }),
    });
  });
  const results: NicheResult[] = [];
  for (const niche of UX_AUDIT_NICHES) {
    process.stdout.write(`[audit:niche] ${niche.id}…\n`);
    const page = await context.newPage();
    page.setDefaultTimeout(45_000);
    let row: NicheResult;
    try {
      row = await auditNicheOnPage(page, base, root, niche);
    } finally {
      await page.close().catch(() => undefined);
    }
    results.push(row);
    onResult?.(row);
    process.stdout.write(`[audit:niche] ${niche.id} ${row.ok ? "PASS" : "FAIL"}\n`);
  }
  return results;
}