/**
 * Launch visual QA: niche hero media on disk + Playwright proof gallery.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Page } from "playwright";
import { sheetTileUrl, sheetsForNiche } from "../src/config/niche-sheets.ts";
import { applyClaimUrl, outreachPresentationForVisualMode } from "../src/lib/axiom/outreach-desk.ts";
import { renderOutreachMessage } from "../src/lib/axiom/funnel.ts";
import { renderTouch, withTrickleTracking } from "../src/lib/axiom/outreach-live-optimizer.ts";
import {
  ensureAllStorefrontSeeds,
  mediaAssetsForNiche,
  outreachFullUrl,
  storefrontPathForNiche,
  UX_AUDIT_NICHES,
  type UxAuditNiche,
} from "./ux-audit-niches.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

const BASE = (
  process.env.BASE_URL ||
  process.env.E2E_BASE_URL ||
  process.env.VERIFY_BASE_URL ||
  "http://127.0.0.1:3000"
).replace(/\/$/, "");

const TMP = join(ROOT, "tmp");
const ASSET_DIR = join(TMP, "proof-sheet-assets");
const HTML_OUT = join(TMP, "launch-proof-sheet.html");

const NICHE_LABEL: Record<string, string> = {
  plumbing: "Plumbing",
  electrical: "Electrical",
  hvac: "HVAC",
  barber: "Barber",
  tattoo: "Tattoo",
  auto_repair: "Auto repair",
  fishing_guide: "Fishing guide",
  hunting_guide: "Hunting guide",
};

const STRESS = {
  businessName: "Rogue Valley Emergency Plumbing & Drain Co.",
  phone: "(541) 555-0194",
  slug: "stedfast-plumbing-drain",
};

const VIEWPORTS = {
  mobile: { width: 390, height: 844, label: "390×844" },
  desktop: { width: 1440, height: 900, label: "1440×900" },
};

function escapeHtml(value: string): string {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function publicDiskPath(urlPath: string): string | null {
  const trimmed = urlPath.trim();
  if (!trimmed.startsWith("/")) return null;
  return join(ROOT, "public", trimmed.replace(/^\//, ""));
}

function collectReferencedAssetPaths(nicheId: string): Set<string> {
  const paths = new Set<string>();
  const niche = UX_AUDIT_NICHES.find((n) => n.id === nicheId);
  if (!niche) return paths;

  const { posterUrl, videoUrl } = mediaAssetsForNiche(niche);
  if (posterUrl) paths.add(posterUrl);
  if (videoUrl) paths.add(videoUrl);

  for (const sheet of sheetsForNiche(nicheId)) {
    if (sheet.src) paths.add(sheet.src);
    for (const tile of sheet.tiles) {
      paths.add(sheetTileUrl(tile, nicheId));
    }
  }
  return paths;
}

type MissingMedia = { niche: string; path: string };

function auditDiskMedia(): MissingMedia[] {
  const missing: MissingMedia[] = [];
  const checked = new Set<string>();
  for (const niche of UX_AUDIT_NICHES) {
    for (const urlPath of collectReferencedAssetPaths(niche.id)) {
      if (checked.has(urlPath)) continue;
      checked.add(urlPath);
      const disk = publicDiskPath(urlPath);
      if (!disk || !existsSync(disk)) {
        missing.push({ niche: niche.id, path: urlPath });
      }
    }
  }
  return missing;
}

function outreachCopyForNiche(niche: UxAuditNiche) {
  const previewUrl = outreachFullUrl(BASE, niche);
  const presentation = outreachPresentationForVisualMode("custom_hero");
  const tokens = {
    business: niche.businessName,
    url: previewUrl,
    city: "Medford",
    county: "Jackson",
    owner: niche.businessName,
  };
  const deskSms = renderOutreachMessage(applyClaimUrl(presentation.sms, previewUrl), tokens);
  const touchSms = renderTouch(
    "b",
    1,
    "sms",
    { businessName: niche.businessName },
    withTrickleTracking(previewUrl, "b"),
  ).body;
  const emailSubject = renderOutreachMessage(applyClaimUrl(presentation.emailSubject, previewUrl), tokens);
  const emailBody = renderOutreachMessage(applyClaimUrl(presentation.emailBody, previewUrl), tokens);
  return { previewUrl, deskSms, touchSms, emailSubject, emailBody };
}

function stressStorefrontPath(): string {
  const params = new URLSearchParams({
    niche: "plumbing",
    greet: "1",
    biz: STRESS.businessName,
    city: "Medford",
    phone: STRESS.phone,
  });
  return `/t/${STRESS.slug}?${params.toString()}`;
}

async function serverReachable(): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8_000);
    const res = await fetch(BASE, { signal: controller.signal });
    clearTimeout(timer);
    return res.status < 500;
  } catch {
    return false;
  }
}

async function ensureDevServer(): Promise<void> {
  if (await serverReachable()) return;
  console.log(`[qa:proof-sheet] Waiting for app at ${BASE} — starting npm run dev…`);
  const child = spawn("npm", ["run", "dev"], {
    cwd: ROOT,
    detached: true,
    stdio: "ignore",
    shell: true,
  });
  child.unref();
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    if (await serverReachable()) {
      console.log("[qa:proof-sheet] Dev server is up.");
      return;
    }
    await new Promise((r) => setTimeout(r, 2_000));
  }
  throw new Error(`App not reachable at ${BASE} after 120s`);
}

type OgMeta = { title: string; description: string; image: string; url: string };

const EXTRACT_OG_SCRIPT = `(() => {
  const meta = (sel) => document.querySelector(sel)?.getAttribute("content")?.trim() ?? "";
  return {
    title: meta('meta[property="og:title"]') || document.title,
    description: meta('meta[property="og:description"]') || meta('meta[name="description"]'),
    image: meta('meta[property="og:image"]') || meta('meta[name="twitter:image"]'),
    url: meta('meta[property="og:url"]') || location.href,
  };
})()`;

async function extractOpenGraph(page: Page): Promise<OgMeta> {
  return page.evaluate(EXTRACT_OG_SCRIPT);
}

async function captureViewport(
  page: Page,
  url: string,
  fileName: { name: string; viewportWidth: number; viewportHeight: number },
) {
  await page.setViewportSize({ width: fileName.viewportWidth, height: fileName.viewportHeight });
  let res = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 120_000 }).catch(() => null);
  if (!res) {
    res = await page.goto(url, { waitUntil: "commit", timeout: 60_000 });
  }
  await page.locator("h1").first().waitFor({ state: "visible", timeout: 45_000 }).catch(() => undefined);
  await page.waitForTimeout(600);
  const outPath = join(ASSET_DIR, fileName.name);
  await page.screenshot({ path: outPath, fullPage: false });
  const og = await extractOpenGraph(page);
  return { ok: Boolean(res?.ok()), status: res?.status() ?? 0, og, rel: `proof-sheet-assets/${fileName.name}` };
}

type CaptureRow = {
  label: string;
  ok: boolean;
  status: number;
  og: OgMeta;
  rel: string;
};

type ProofRow = {
  id: string;
  title: string;
  storePath: string;
  storeUrl: string;
  previewUrl: string;
  deskSms: string;
  touchSms: string;
  emailSubject: string;
  emailBody: string;
  og: OgMeta;
  captures: CaptureRow[];
};

function buildHtml({
  missing,
  rows,
  generatedAt,
}: {
  missing: MissingMedia[];
  rows: ProofRow[];
  generatedAt: string;
}): string {
  const missingBlock =
    missing.length === 0
      ? `<p class="ok">All referenced hero videos and image assets exist under <code>public/</code>.</p>`
      : `<div class="alert">
          <h2>Missing media (${missing.length})</h2>
          <ul>${missing.map((m) => `<li><strong>${escapeHtml(m.niche)}</strong> — <code>${escapeHtml(m.path)}</code></li>`).join("")}</ul>
        </div>`;

  const sections = rows
    .map((row) => {
      const shots = row.captures
        .map(
          (c) => `<figure>
            <figcaption>${escapeHtml(c.label)} · HTTP ${c.status}</figcaption>
            <img src="${escapeHtml(c.rel)}" alt="${escapeHtml(row.title)} ${escapeHtml(c.label)}" loading="lazy" />
          </figure>`,
        )
        .join("");

      const ogCard = `<div class="og-card">
        <div class="og-title">${escapeHtml(row.og.title || "—")}</div>
        <div class="og-desc">${escapeHtml(row.og.description || "—")}</div>
        <div class="og-url">${escapeHtml(row.og.url || row.previewUrl)}</div>
        ${row.og.image ? `<div class="og-img"><img src="${escapeHtml(row.og.image)}" alt="og:image" /></div>` : ""}
      </div>`;

      return `<section id="${escapeHtml(row.id)}">
        <h2>${escapeHtml(row.title)}</h2>
        <p class="meta">Storefront: <a href="${escapeHtml(row.storeUrl)}">${escapeHtml(row.storePath)}</a></p>
        <div class="grid shots">${shots}</div>
        <div class="grid copy">
          <div class="panel">
            <h3>Outbound SMS (desk)</h3>
            <pre>${escapeHtml(row.deskSms)}</pre>
          </div>
          <div class="panel">
            <h3>Touch 1 SMS</h3>
            <pre>${escapeHtml(row.touchSms)}</pre>
          </div>
          <div class="panel">
            <h3>OpenGraph / link preview</h3>
            ${ogCard}
          </div>
          <div class="panel email">
            <h3>Email outreach</h3>
            <p><strong>Subject:</strong> ${escapeHtml(row.emailSubject)}</p>
            <pre>${escapeHtml(row.emailBody)}</pre>
          </div>
        </div>
      </section>`;
    })
    .join("\n");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Axiom · Launch proof sheet</title>
  <style>
    :root { --obsidian:#050507; --hud:#00f2fe; --gold:#FFE500; --muted:#94a3b8; }
    * { box-sizing: border-box; }
    body { margin:0; font-family: ui-sans-serif, system-ui, sans-serif; background: var(--obsidian); color: #e2e8f0; line-height: 1.45; }
    header { padding: 1.25rem 1.5rem; border-bottom: 1px solid #1e293b; background: linear-gradient(180deg,#0b1220,#050507); }
    h1 { margin:0; font-size:1.35rem; letter-spacing:.04em; color: var(--hud); }
    .sub { color: var(--muted); font-size:.85rem; margin-top:.35rem; }
    main { padding: 1rem 1.5rem 3rem; max-width: 1480px; margin: 0 auto; }
    .alert { background: #3f1018; border: 1px solid #ff2a3d; padding: 1rem 1.25rem; border-radius: 8px; margin-bottom: 1.5rem; }
    .alert h2 { margin:0 0 .5rem; color: #fecaca; font-size: 1rem; }
    .ok { color: #86efac; }
    section { margin: 2.5rem 0; padding-top: 1rem; border-top: 1px solid #1e293b; }
    section h2 { color: var(--gold); margin: 0 0 .5rem; }
    .meta { font-size: .85rem; color: var(--muted); }
    .meta a { color: var(--hud); }
    .grid.shots { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 1rem; margin: 1rem 0; }
    .grid.copy { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 1rem; }
    figure { margin:0; border: 1px solid #334155; border-radius: 8px; overflow: hidden; background: #0f172a; }
    figcaption { font-size: .75rem; padding: .4rem .6rem; color: var(--muted); border-bottom: 1px solid #334155; }
    img { width: 100%; display: block; height: auto; }
    .panel { border: 1px solid #334155; border-radius: 8px; padding: .75rem 1rem; background: #0f172a; }
    .panel h3 { margin: 0 0 .5rem; font-size: .8rem; text-transform: uppercase; letter-spacing: .06em; color: var(--hud); }
    pre { white-space: pre-wrap; word-break: break-word; margin: 0; font-size: .8rem; font-family: ui-monospace, monospace; }
    .og-card { border: 1px solid #475569; border-radius: 6px; padding: .6rem; background: #020617; font-size: .8rem; }
    .og-title { font-weight: 600; color: #f8fafc; }
    .og-desc { color: var(--muted); margin: .35rem 0; }
    .og-url { color: #64748b; font-size: .75rem; word-break: break-all; }
    .og-img img { max-height: 120px; width: auto; margin-top: .5rem; border-radius: 4px; }
    .panel.email pre { margin-top: .5rem; }
  </style>
</head>
<body>
  <header>
    <h1>Axiom launch proof sheet</h1>
    <p class="sub">Generated ${escapeHtml(generatedAt)} · BASE_URL ${escapeHtml(BASE)} · 8 niches · non-destructive QA</p>
  </header>
  <main>
    ${missingBlock}
    ${sections}
  </main>
</body>
</html>`;
}

async function main(): Promise<void> {
  mkdirSync(ASSET_DIR, { recursive: true });
  ensureAllStorefrontSeeds(ROOT);
  const missing = auditDiskMedia();

  await ensureDevServer();

  const browser = await chromium.launch({ headless: true });
  const rows: ProofRow[] = [];

  try {
    const context = await browser.newContext();
    const page = await context.newPage();

    for (const niche of UX_AUDIT_NICHES) {
      const copy = outreachCopyForNiche(niche);
      const storePath = storefrontPathForNiche(niche);
      const storeUrl = `${BASE}${storePath}`;
      const captures: CaptureRow[] = [];
      let og: OgMeta = { title: "", description: "", image: "", url: "" };

      for (const [key, vp] of Object.entries(VIEWPORTS)) {
        const name = `${niche.id}-${key}.png`;
        const shot = await captureViewport(page, storeUrl, {
          name,
          viewportWidth: vp.width,
          viewportHeight: vp.height,
        });
        captures.push({ label: vp.label, ...shot });
        if (key === "desktop") og = shot.og;
      }

      rows.push({
        id: niche.id,
        title: NICHE_LABEL[niche.id] ?? niche.id,
        storePath,
        storeUrl,
        previewUrl: copy.previewUrl,
        deskSms: copy.deskSms,
        touchSms: copy.touchSms,
        emailSubject: copy.emailSubject,
        emailBody: copy.emailBody,
        og,
        captures,
      });
    }

    const stressPath = stressStorefrontPath();
    const stressUrl = `${BASE}${stressPath}`;
    const stressCaptures: CaptureRow[] = [];
    let stressOg: OgMeta = { title: "", description: "", image: "", url: "" };
    for (const [key, vp] of Object.entries(VIEWPORTS)) {
      const name = `plumbing-stress-${key}.png`;
      const shot = await captureViewport(page, stressUrl, {
        name,
        viewportWidth: vp.width,
        viewportHeight: vp.height,
      });
      stressCaptures.push({ label: vp.label, ...shot });
      if (key === "desktop") stressOg = shot.og;
    }
    const plumbingNiche = UX_AUDIT_NICHES.find((n) => n.id === "plumbing");
    const stressCopy = plumbingNiche
      ? outreachCopyForNiche({
          ...plumbingNiche,
          businessName: STRESS.businessName,
        })
      : null;

    rows.splice(1, 0, {
      id: "plumbing-stress",
      title: `Plumbing · long name stress (${STRESS.businessName})`,
      storePath: stressPath,
      storeUrl: stressUrl,
      previewUrl: stressCopy?.previewUrl ?? stressUrl,
      deskSms: stressCopy?.deskSms ?? "",
      touchSms: stressCopy?.touchSms ?? "",
      emailSubject: stressCopy?.emailSubject ?? "",
      emailBody: stressCopy?.emailBody ?? "",
      og: stressOg,
      captures: stressCaptures,
    });

    await context.close();
  } finally {
    await browser.close();
  }

  const html = buildHtml({
    missing,
    rows,
    generatedAt: new Date().toISOString(),
  });
  writeFileSync(HTML_OUT, html, "utf8");

  console.log("");
  if (missing.length) {
    console.log(`MISSING MEDIA (${missing.length}):`);
    for (const m of missing) {
      console.log(`  [${m.niche}] ${m.path}`);
    }
  } else {
    console.log("MISSING MEDIA: none (all referenced hero/sheet assets found under public/)");
  }
  console.log("");
  console.log(`Proof sheet: ${HTML_OUT}`);
}

main().catch((err: unknown) => {
  console.error("[qa:proof-sheet]", err instanceof Error ? err.message : err);
  process.exit(1);
});