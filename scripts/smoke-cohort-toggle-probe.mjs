/** Probe smoke QA/approve + draft queue promote without live send (simulation). */
import { config as loadDotenv } from "dotenv";
import pg from "pg";
import { randomBytes } from "node:crypto";

loadDotenv({ path: ".env.local" });
loadDotenv({ path: ".env" });

const BASE = (process.env.E2E_BASE_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const MASTER_KEY = (process.env.MASTER_ADMIN_BYPASS_KEY || "").trim();
const SLUG = "stedfast-plumbing-drain";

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
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
await c.connect();
const id = `oq_smoke_probe_${randomBytes(4).toString("hex")}`;
await c.query(
  `insert into outreach_queue (
    id, business_name, phone, email, niche, channel, status, scheduled_for,
    lead_slug, campaign_id, detail, approval_state, media_qa_passed
  ) values (
    $1, 'Smoke probe', '5415550100', '', 'plumbing', 'sms', 'draft', now(),
    $2, 'smoke_probe', 'smoke cohort probe', 'draft', false
  ) on conflict (id) do nothing`,
  [id, SLUG],
);

await post("smoke_media_qa", { leadSlug: SLUG, passed: true });
await post("smoke_outreach_approved", { leadSlug: SLUG, approved: true });

const after = await c.query(
  `select status, approval_state, media_qa_passed, detail from outreach_queue where id = $1`,
  [id],
);
const lead = await c.query(
  `select outreach_status, media_qa_passed, outreach_approved from preloaded_leads where lead_slug = $1`,
  [SLUG],
);

const { getSql } = await import("../src/lib/db.ts");
const sql = await getSql();
const { processOutreachQueue } = await import("../src/lib/axiom/outreach-scheduler.server.ts");
const tallies = await processOutreachQueue(sql);
const afterSend = await c.query(`select status, detail from outreach_queue where id = $1`, [id]);

console.log(
  JSON.stringify(
    {
      slug: SLUG,
      outreachMode: process.env.OUTREACH_MODE || "(unset)",
      queueAfterApprove: after.rows[0] || null,
      leadAfterApprove: lead.rows[0] || null,
      processOutreachQueue: tallies,
      queueAfterProcessor: afterSend.rows[0] || null,
      liveSendBlocked: (process.env.OUTREACH_MODE || "").toLowerCase() !== "live",
    },
    null,
    2,
  ),
);

await c.query(`delete from outreach_queue where id = $1`, [id]);
await c.query(
  `update preloaded_leads set media_qa_passed=false, outreach_approved=false, outreach_status='draft' where lead_slug=$1 and smoke_test_batch='plumbing_electrical_5'`,
  [SLUG],
);
await c.end();