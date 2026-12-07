#!/usr/bin/env node
/**
 * One-shot hero routing backfill against DATABASE_URL (no HTTP / master desk).
 * Usage: node scripts/backfill-lead-hero-routing.mjs [--limit=5000] [--loop]
 */
import { config as loadDotenv } from "dotenv";
import pg from "pg";
import {
  collectDatabaseUrls,
  pgPoolOptions,
  preferIpv4DatabaseUrl,
} from "./migrate-url.mjs";

loadDotenv({ path: ".env.local" });
loadDotenv({ path: ".env" });

const databaseUrl = preferIpv4DatabaseUrl(collectDatabaseUrls());
if (!databaseUrl) {
  console.error("[backfill-hero] DATABASE_URL is not set.");
  process.exit(1);
}

const { classifyLeadHeroRoute } = await import("../src/lib/axiom/lead-hero-routing.ts");
const { VISUAL_MODE_SAMPLE } = await import("../src/lib/axiom/outreach-desk.ts");

const batchArg = process.argv.find((a) => a.startsWith("--limit="));
const batchLimit = Math.min(5000, Math.max(1, Number(batchArg?.split("=")[1] || 5000)));
const loopUntilDone = process.argv.includes("--loop");

function routingInputFromRow(row) {
  return {
    id: String(row.id ?? ""),
    tradeType: String(row.trade_type ?? ""),
    tradeLabel: String(row.trade_label ?? ""),
    niche: String(row.niche ?? ""),
    datasetImages: row.dataset_images,
    heroImageUrl: String(row.hero_image_url ?? ""),
    heroVideoUrl: String(row.hero_video_url ?? ""),
    customHeroUrl: String(row.custom_hero_url ?? ""),
    website: String(row.website ?? ""),
    hasWebsite: typeof row.has_website === "boolean" ? row.has_website : null,
    shopId: String(row.shop_id ?? ""),
    claimed: typeof row.claimed === "boolean" ? row.claimed : null,
    visualMode: String(row.visual_mode ?? ""),
    visualStatus: String(row.visual_status ?? ""),
    heroStatus: String(row.hero_status ?? ""),
    outreachStatus: String(row.outreach_status ?? ""),
  };
}

async function countUnrouted(client) {
  const r = await client.query(
    `select count(*)::bigint as n from preloaded_leads where coalesce(hero_status, '') = ''`,
  );
  return Number(r.rows[0]?.n ?? 0);
}

async function runBatch(client) {
  const { rows } = await client.query(
    `select
      id, trade_type, trade_label, niche, dataset_images, hero_image_url, hero_video_url,
      custom_hero_url, website, has_website, shop_id, claimed, visual_mode, visual_status,
      coalesce(hero_status, '') as hero_status, coalesce(outreach_status, '') as outreach_status
    from preloaded_leads
    where coalesce(hero_status, '') = ''
    order by id asc
    limit $1`,
    [batchLimit],
  );
  if (rows.length === 0) return 0;
  const tuples = [];
  for (const row of rows) {
    const route = classifyLeadHeroRoute(routingInputFromRow(row));
    if (route.path === "custom") continue;
    const existingVideo = String(row.hero_video_url ?? "").trim();
    const nextVideo =
      route.path === "A" && !existingVideo ? route.defaultVideoUrl : existingVideo;
    tuples.push([
      String(row.id),
      route.heroStatus,
      route.outreachStatus,
      nextVideo,
      route.path === "A" ? VISUAL_MODE_SAMPLE : String(row.visual_mode ?? VISUAL_MODE_SAMPLE),
      route.path === "A" ? "unverified" : String(row.visual_status ?? "unverified"),
    ]);
  }
  if (tuples.length === 0) return 0;
  const cols = ["id", "hero_status", "outreach_status", "hero_video_url", "visual_mode", "visual_status"];
  const values = [];
  const params = [];
  let i = 1;
  for (const t of tuples) {
    values.push(`($${i},$${i + 1},$${i + 2},$${i + 3},$${i + 4},$${i + 5})`);
    params.push(...t);
    i += 6;
  }
  await client.query(
    `update preloaded_leads as p
     set hero_status = v.hero_status,
         outreach_status = v.outreach_status,
         hero_video_url = v.hero_video_url,
         visual_mode = v.visual_mode,
         visual_status = v.visual_status,
         hero_routed_at = now()
     from (values ${values.join(",")})
       as v(id, hero_status, outreach_status, hero_video_url, visual_mode, visual_status)
     where p.id = v.id`,
    params,
  );
  return tuples.length;
}

async function printStats(client) {
  const totals = await client.query(`
    select coalesce(nullif(hero_status, ''), 'unrouted') as hero_status, count(*)::bigint as n
    from preloaded_leads
    group by 1
    order by 1
  `);
  console.log("\n[backfill-hero] Global hero_status counts:");
  for (const row of totals.rows) {
    console.log(`  ${row.hero_status}: ${row.n}`);
  }
  const byNiche = await client.query(`
    select
      coalesce(nullif(btrim(niche), ''), nullif(btrim(trade_type), ''), 'unknown') as niche,
      coalesce(nullif(hero_status, ''), 'unrouted') as hero_status,
      count(*)::bigint as n
    from preloaded_leads
    group by 1, 2
    order by 1, 2
  `);
  const map = new Map();
  for (const row of byNiche.rows) {
    const niche = row.niche;
    const bucket = map.get(niche) ?? {
      niche,
      auto_default_ready: 0,
      needs_axiom_recreation: 0,
      custom_axiom_uploaded: 0,
      unrouted: 0,
    };
    const k = row.hero_status;
    const n = Number(row.n);
    if (k === "auto_default_ready") bucket.auto_default_ready = n;
    else if (k === "needs_axiom_recreation") bucket.needs_axiom_recreation = n;
    else if (k === "custom_axiom_uploaded") bucket.custom_axiom_uploaded = n;
    else if (k === "unrouted") bucket.unrouted = n;
    map.set(niche, bucket);
  }
  console.log("\n[backfill-hero] Per-niche breakdown:");
  for (const row of [...map.values()].sort((a, b) => a.niche.localeCompare(b.niche))) {
    console.log(
      `  ${row.niche}: auto=${row.auto_default_ready} makeover=${row.needs_axiom_recreation} custom=${row.custom_axiom_uploaded} unrouted=${row.unrouted}`,
    );
  }
}

const pool = new pg.Pool(pgPoolOptions(databaseUrl));
const client = await pool.connect();
try {
  await client.query("set statement_timeout = 0");
  await client.query("set lock_timeout = '120s'");
  await client.query(`
    create index if not exists idx_preloaded_leads_hero_unrouted
    on preloaded_leads (id)
    where hero_status = ''
  `);
  let unrouted = await countUnrouted(client);
  console.log(`[backfill-hero] Starting. unrouted=${unrouted} batch=${batchLimit}`);
  if (!loopUntilDone && unrouted > 0) {
    const n = await runBatch(client);
    unrouted = await countUnrouted(client);
    console.log(`[backfill-hero] Batch updated=${n} remaining unrouted=${unrouted}`);
  } else {
    let round = 0;
    while (unrouted > 0) {
      round += 1;
      const n = await runBatch(client);
      unrouted = await countUnrouted(client);
      console.log(`[backfill-hero] Round ${round} updated=${n} remaining unrouted=${unrouted}`);
      if (n === 0) break;
    }
  }
  await printStats(client);
} finally {
  client.release();
  await pool.end();
}