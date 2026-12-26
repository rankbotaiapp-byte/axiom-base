/**
 * 5-shop smoke cohort proof runner (DB tag + preview + master toggles + attribution probe).
 * Does not send live SMS/voice. Uses localhost master auto-attach when loopback.
 */
import { config as loadDotenv } from "dotenv";
import pg from "pg";

loadDotenv({ path: ".env.local" });
loadDotenv({ path: ".env" });

const BATCH = "plumbing_electrical_5";
const BASE = (process.env.E2E_BASE_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const MASTER_KEY = (process.env.MASTER_ADMIN_BYPASS_KEY || "").trim();
/** Canonical cohort — each must have shops.slug = lead_slug before proof. */
const COHORT_FIVE = [
  "grants-pass-electric",
  "stedfast-plumbing-drain",
  "sms-inbound-preflight",
  "accurate-plumbing",
  "accurate-plumbing-solutions",
];
const PREFERRED_SLUGS = COHORT_FIVE;

function authHeaders() {
  const h = { "content-type": "application/json" };
  if (MASTER_KEY.length >= 12) {
    h.authorization = `Bearer ${MASTER_KEY}`;
    h["x-master-key"] = MASTER_KEY;
  }
  return h;
}

async function schemaOk(client) {
  const mig = await client.query(
    `select name from _migrations where name in ('0141_smoke_test_cohort.sql','0142_revenue_distribution_loop.sql') order by name`,
  );
  const cols141 = await client.query(
    `select column_name from information_schema.columns where table_name='preloaded_leads' and column_name in ('smoke_test_batch','media_qa_passed','outreach_approved','trial_started_at','first_value_at','converted_plan')`,
  );
  const cols142 = await client.query(
    `select column_name from information_schema.columns where table_name='shop_social_posts' and column_name in ('approval_state','media_qa_passed','ad_spend_cap_cents')`,
  );
  return {
    migrations: mig.rows.map((r) => r.name),
    preloadedLeads: cols141.rows.map((r) => r.column_name).sort(),
    shopSocialPosts: cols142.rows.map((r) => r.column_name).sort(),
  };
}

async function pickFive(client) {
  const pref = await client.query(
    `select pl.lead_slug, pl.business_name, coalesce(pl.trade_type,'') as trade_type, coalesce(pl.niche,'') as niche,
            exists(select 1 from shops s where s.slug = pl.lead_slug) as has_shop
     from preloaded_leads pl
     where pl.lead_slug = any($1::text[])
     order by array_position($1::text[], pl.lead_slug)`,
    [COHORT_FIVE],
  );
  if (pref.rows.length < 5 || pref.rows.some((r) => !r.has_shop)) {
    throw new Error(
      `Cohort requires 5 shop-backed rows; run provision-missing-shops + swap-shop-backed first (${pref.rows.length} rows)`,
    );
  }
  return pref.rows;
}

async function tagBatch(client, slugs) {
  await client.query(
    `update preloaded_leads set smoke_test_batch = $1 where lead_slug = any($2::text[])`,
    [BATCH, slugs],
  );
}

async function storefrontPreview(slug, situation = "dispatch_open") {
  const url = `${BASE}/t/${encodeURIComponent(slug)}?situation=${situation}&tenant_slug=${encodeURIComponent(slug)}&channel=smoke_test&campaign_id=smoke_${BATCH}`;
  try {
    const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(25_000) });
    const html = await res.text();
    const hasVideo = /<video/i.test(html);
    const hasHeadline = html.length > 2000;
    const situationInPage = /dispatch|plumb|electr|book|service/i.test(html);
    return { ok: res.ok, status: res.status, hasVideo, hasHeadline, situationInPage, bytes: html.length };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

async function masterPost(action, body) {
  const res = await fetch(`${BASE}/api/master/founder-cockpit`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ action, ...body }),
    signal: AbortSignal.timeout(60_000),
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

async function queueStatus(client, slug) {
  const rows = await client.query(
    `select status, approval_state, media_qa_passed, coalesce(detail,'') as detail
     from outreach_queue where lead_slug = $1 order by created_at desc limit 3`,
    [slug],
  );
  return rows.rows;
}

async function leadRow(client, slug) {
  const rows = await client.query(
    `select lead_slug, media_qa_passed, outreach_approved, outreach_status, smoke_test_batch,
            trial_started_at::text, first_value_at::text, converted_plan
     from preloaded_leads where lead_slug = $1 limit 1`,
    [slug],
  );
  return rows.rows[0] || null;
}

async function attributionProbe(slug) {
  const attr = {
    tenant_slug: slug,
    situation_tag: "dispatch_open",
    channel: "smoke_test",
    campaign_id: `smoke_${BATCH}`,
    post_id: "smoke_post_probe",
    utm_campaign: `smoke_${BATCH}`,
  };
  const { bookingAttributionFromAnswers, mergeDistributionAttribution, bookingAttributionToSqlJson } =
    await import("../src/lib/axiom/booking-attribution.ts");
  const parsed = bookingAttributionFromAnswers({
    ...attr,
    tenant_slug: slug,
    situation_tag: "dispatch_open",
    channel: "smoke_test",
    campaign_id: `smoke_${BATCH}`,
  });
  const merged = mergeDistributionAttribution(parsed, { tenant_slug: slug });
  const json = bookingAttributionToSqlJson(merged);
  const stripeCheckoutMetadata = {
    "metadata[tenant_slug]": slug,
    "metadata[situation_tag]": "dispatch_open",
    "metadata[channel]": "smoke_test",
    "metadata[campaign_id]": `smoke_${BATCH}`,
    "payment_intent_data[metadata][tenant_slug]": slug,
    "payment_intent_data[metadata][situation_tag]": "dispatch_open",
    "payment_intent_data[metadata][channel]": "smoke_test",
    "payment_intent_data[metadata][campaign_id]": `smoke_${BATCH}`,
    note: "Contract keys from buildDepositHoldCheckoutParams (deposit-hold.ts)",
  };
  const cockpit = await fetch(`${BASE}/api/master/founder-cockpit?realOnly=0`, {
    cache: "no-store",
    headers: authHeaders(),
    signal: AbortSignal.timeout(90_000),
  }).then((r) => r.json().catch(() => null));
  const revenueLoop = cockpit?.revenueLoop ? true : cockpit?.smokeCohort ? true : Boolean(cockpit?.money);
  return {
    bookingAttributionJson: JSON.parse(json),
    stripeCheckoutMetadata,
    founderCockpitOk: cockpit?.ok === true,
    revenueLoopPresent: Boolean(cockpit?.revenueLoop),
    smokeCohortShops: cockpit?.smokeCohort?.shops?.length ?? 0,
    outreachMode: process.env.OUTREACH_MODE || "(unset)",
  };
}

async function main() {
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) {
    console.error("DATABASE_URL missing");
    process.exit(2);
  }
  const client = new pg.Client({ connectionString: dbUrl });
  await client.connect();

  const report = { batch: BATCH, base: BASE, schema: null, shops: [], attributionProbe: null };

  report.schema = await schemaOk(client);
  const five = await pickFive(client);
  if (five.length < 5) {
    console.error(`Only found ${five.length} plumbing/electrical leads`);
  }
  const slugs = five.map((r) => r.lead_slug);
  await tagBatch(client, slugs);

  for (const row of five) {
    const slug = row.lead_slug;
    const preview = await storefrontPreview(slug);
    let lead = await leadRow(client, slug);

    lead = await leadRow(client, slug);
    const queues = await queueStatus(client, slug);

    report.shops.push({
      slug,
      businessName: row.business_name,
      tradeType: row.trade_type || row.niche,
      hasShop: row.has_shop,
      preview,
      media_qa_passed: lead?.media_qa_passed ?? false,
      outreach_approved: lead?.outreach_approved ?? false,
      outreach_status: lead?.outreach_status ?? "",
      outreach_queue: queues,
    });
  }

  const primary = slugs[0] || COHORT_FIVE[0];
  if (primary) {
    report.attributionProbe = await attributionProbe(primary);
  }

  report.trackingTemplate = slugs.map((slug) => ({
    lead_slug: slug,
    trial_started_at: null,
    first_value_at: null,
    converted_plan: "none",
  }));

  console.log(JSON.stringify(report, null, 2));
  await client.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});