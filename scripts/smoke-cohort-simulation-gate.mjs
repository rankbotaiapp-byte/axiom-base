/**
 * Simulation-only: enqueue draft SMS rows + processOutreachQueue; assert no live send.
 */
import { config as loadDotenv } from "dotenv";
import pg from "pg";
import { randomBytes } from "node:crypto";

loadDotenv({ path: ".env.local" });
loadDotenv({ path: ".env" });

const BATCH = "plumbing_electrical_5";
const mode = (process.env.OUTREACH_MODE || "").toLowerCase();
if (mode === "live") {
  console.error("Refusing to run with OUTREACH_MODE=live");
  process.exit(2);
}

const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
await c.connect();

const ids = [];
for (const [label, leadSlug, qMediaQa] of [
  ["blocked_no_lead_qa", "stedfast-plumbing-drain", false],
  ["lead_qa_pending_queue_draft", "grants-pass-electric", false],
]) {
  const id = `oq_sim_${label}_${randomBytes(3).toString("hex")}`;
  ids.push(id);
  await c.query(
    `insert into outreach_queue (
      id, business_name, phone, email, niche, channel, status, scheduled_for,
      lead_slug, campaign_id, detail, approval_state, media_qa_passed, situation_tag
    ) values (
      $1, 'Sim gate probe', '5415550101', '', 'plumbing', 'sms',
      case when $4 then 'pending' else 'draft' end,
      now(), $2, 'smoke_sim_probe', $3, 'draft', $5, 'smoke_sim'
    )`,
    [id, leadSlug, `smoke sim ${label}`, false, qMediaQa],
  );
}

const before = await c.query(
  `select id, lead_slug, status, approval_state, media_qa_passed from outreach_queue where id = any($1::text[])`,
  [ids],
);

const { getSql } = await import("../src/lib/db.ts");
const sql = await getSql();
const { processOutreachQueue } = await import("../src/lib/axiom/outreach-scheduler.server.ts");
const tallies = await processOutreachQueue(sql);

const after = await c.query(
  `select id, lead_slug, status, approval_state, media_qa_passed, left(detail,120) as detail from outreach_queue where id = any($1::text[])`,
  [ids],
);

await c.query(`delete from outreach_queue where id = any($1::text[])`, [ids]);

console.log(
  JSON.stringify(
    {
      outreachMode: process.env.OUTREACH_MODE || "(unset)",
      before: before.rows,
      processOutreachQueue: tallies,
      after: after.rows,
      cleanupIds: ids,
      sentMustBeZero: tallies.sent === 0,
    },
    null,
    2,
  ),
);

await c.end();