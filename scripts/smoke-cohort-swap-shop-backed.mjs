/**
 * Reset smoke batch to the canonical 5 shop-backed slugs (run after provision-missing-shops).
 */
import { config as loadDotenv } from "dotenv";
import pg from "pg";

loadDotenv({ path: ".env.local" });
loadDotenv({ path: ".env" });

const BATCH = "plumbing_electrical_5";
const COHORT_FIVE = [
  "grants-pass-electric",
  "stedfast-plumbing-drain",
  "sms-inbound-preflight",
  "accurate-plumbing",
  "accurate-plumbing-solutions",
];

const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
await c.connect();

const five = COHORT_FIVE;
for (const slug of five) {
  const shop = await c.query(`select id from shops where slug = $1 limit 1`, [slug]);
  if (!shop.rows[0]) {
    console.error(`Missing shops row for ${slug} — run smoke-cohort-provision-missing-shops.mjs first`);
    process.exit(1);
  }
}

await c.query(`update preloaded_leads set smoke_test_batch = '' where smoke_test_batch = $1`, [BATCH]);
await c.query(
  `update preloaded_leads set
     smoke_test_batch = $1,
     outreach_status = 'draft',
     media_qa_passed = false,
     outreach_approved = false,
     converted_plan = coalesce(nullif(converted_plan,''), 'none')
   where lead_slug = any($2::text[])`,
  [BATCH, five],
);

const verify = await c.query(
  `select pl.lead_slug, pl.business_name,
          exists(select 1 from shops s where s.slug = pl.lead_slug) as has_shop
   from preloaded_leads pl where smoke_test_batch = $1 order by pl.business_name`,
  [BATCH],
);
console.log(JSON.stringify({ five, verify: verify.rows }, null, 2));
await c.end();