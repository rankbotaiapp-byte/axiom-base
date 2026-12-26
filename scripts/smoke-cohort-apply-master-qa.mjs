/** Set smoke_media_qa + smoke_outreach_approved on shop-backed cohort slugs. */
import { config as loadDotenv } from "dotenv";

loadDotenv({ path: ".env.local" });
loadDotenv({ path: ".env" });

const BASE = (process.env.E2E_BASE_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const MASTER_KEY = (process.env.MASTER_ADMIN_BYPASS_KEY || "").trim();
const SLUGS = ["stedfast-plumbing-drain", "sms-inbound-preflight", "grants-pass-electric"];

function authHeaders() {
  const h = { "content-type": "application/json" };
  if (MASTER_KEY.length >= 12) {
    h.authorization = `Bearer ${MASTER_KEY}`;
    h["x-master-key"] = MASTER_KEY;
  }
  return h;
}

async function post(action, body) {
  const res = await fetch(`${BASE}/api/master/founder-cockpit`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ action, ...body }),
    signal: AbortSignal.timeout(60_000),
  });
  return { status: res.status, ok: res.ok, json: await res.json().catch(() => ({})) };
}

async function previewOk(slug) {
  const url = `${BASE}/t/${encodeURIComponent(slug)}?situation=dispatch_open`;
  const res = await fetch(url, { signal: AbortSignal.timeout(25_000) });
  const html = await res.text();
  return { ok: res.ok && html.length > 2000, status: res.status };
}

const report = [];
for (const leadSlug of SLUGS) {
  const prev = await previewOk(leadSlug);
  if (!prev.ok) {
    report.push({ leadSlug, skipped: true, preview: prev });
    continue;
  }
  const qa = await post("smoke_media_qa", { leadSlug, passed: true });
  const appr = await post("smoke_outreach_approved", { leadSlug, approved: true });
  report.push({ leadSlug, preview: prev, smoke_media_qa: qa, smoke_outreach_approved: appr });
}

console.log(JSON.stringify(report, null, 2));