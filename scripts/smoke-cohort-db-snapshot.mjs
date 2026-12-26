import { config as loadDotenv } from "dotenv";
import pg from "pg";

loadDotenv({ path: ".env.local" });
loadDotenv({ path: ".env" });

const cleanup = process.argv.includes("--cleanup-probe");
const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
await c.connect();
if (cleanup) {
  const del = await c.query(`delete from outreach_queue where detail = 'smoke cohort probe'`);
  console.log("cleanup probe rows:", del.rowCount);
}
const rows = await c.query(
  `select lead_slug, media_qa_passed, outreach_approved, outreach_status, converted_plan,
          trial_started_at::text, first_value_at::text
   from preloaded_leads where smoke_test_batch='plumbing_electrical_5' order by business_name`,
);
const q = await c.query(
  `select lead_slug, status, approval_state, media_qa_passed, left(detail,100) as detail
   from outreach_queue
   where lead_slug in (select lead_slug from preloaded_leads where smoke_test_batch='plumbing_electrical_5')
   order by created_at desc limit 15`,
);
console.log(JSON.stringify({ leads: rows.rows, queues: q.rows }, null, 2));
await c.end();