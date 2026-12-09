#!/usr/bin/env node
/**
 * Batched hero routing SQL (avoids single-table deadlocks on large preloaded_leads).
 * Small batches + statement_timeout disabled per connection + reconnect retries.
 */
import { config as loadDotenv } from "dotenv";
import pg from "pg";
import { collectDatabaseUrls, pgPoolOptions, preferIpv4DatabaseUrl } from "./migrate-url.mjs";

loadDotenv({ path: ".env.local" });
loadDotenv({ path: ".env" });

const databaseUrl = preferIpv4DatabaseUrl(collectDatabaseUrls());
if (!databaseUrl) {
  console.error("[hero-sql] DATABASE_URL missing");
  process.exit(1);
}

/** Keep batches small for Supabase pooler / statement limits. */
const BATCH = 500;
const RETRY_WAIT_MS = 3000;
const MAX_RETRY_ATTEMPTS = 10_000;

const STOCK_HERO_SQL = `
  btrim(coalesce(hero_image_url, '')) = ''
  or hero_image_url like '/media/axio-plumber-hero%'
  or hero_image_url like '/media/plumbing-emergency-hero%'
  or hero_image_url like '/media/infrastructure-hero-animation%'
  or hero_image_url like '/media/electrical-default-hero%'
  or hero_image_url like '/media/electrical-hero-animation%'
  or hero_image_url like '/media/hvac-default-hero%'
  or hero_image_url like '/media/hvac-default-hero-anmation%'
  or hero_image_url like '/media/hvac-hero-animation%'
  or hero_image_url like '/media/auto-mechanic-default%'
  or hero_image_url like '/media/auto-repair-default%'
  or hero_image_url like '/media/fishing-default-hero%'
  or hero_image_url like '/media/fishing-hero%'
  or hero_image_url like '/media/hunting-guide-default%'
  or hero_image_url like '/media/hunting-hero%'
  or hero_image_url like '/media/barber-default%'
  or hero_image_url like '/media/barber-default-hero-animation%'
  or hero_image_url like '/media/tattoo-default%'
  or hero_image_url like '/media/tattoo-shop-default%'
  or hero_image_url like '/media/beauty-salon-default%'
`;

const UNROUTED = `coalesce(nullif(btrim(hero_status), ''), '') = ''`;

const HAS_REAL_HERO_IMAGE = `
  (
    btrim(coalesce(hero_image_url, '')) <> ''
    and not (${STOCK_HERO_SQL})
  )
  or (
    btrim(coalesce(custom_hero_url, '')) <> ''
    and custom_hero_url not like '/media/axio-plumber-hero%'
    and custom_hero_url not like '/media/electrical-default-hero%'
    and custom_hero_url not like '/media/hvac-default-hero%'
    and custom_hero_url not like '/media/hvac-default-hero-anmation%'
    and custom_hero_url not like '/media/barber-default%'
    and custom_hero_url not like '/media/barber-default-hero-animation%'
  )
`;

const NEEDS_MAKEOVER = `
  coalesce(jsonb_array_length(dataset_images), 0) > 0
  or (${HAS_REAL_HERO_IMAGE})
  or btrim(coalesce(shop_id::text, '')) <> ''
  or claimed is true
  or (length(btrim(coalesce(website, ''))) > 6 and coalesce(has_website, true))
`;

const STEP1_SQL = `
  with batch as (
    select id from preloaded_leads
    where ${UNROUTED} and (${NEEDS_MAKEOVER})
    order by id
    limit ${BATCH}
  )
  update preloaded_leads p
  set
    hero_status = 'needs_axiom_recreation',
    outreach_status = 'held',
    hero_routed_at = now()
  from batch
  where p.id = batch.id
`;

const STEP2_SQL = `
  with batch as (
    select id from preloaded_leads
    where ${UNROUTED}
    order by id
    limit ${BATCH}
  )
  update preloaded_leads p
  set
    hero_status = 'auto_default_ready',
    outreach_status = case when btrim(coalesce(outreach_status, '')) = '' then 'ready_to_fire' else outreach_status end,
    hero_video_url = case
      when btrim(coalesce(p.hero_video_url, '')) <> '' then p.hero_video_url
      when p.niche in ('electrical', 'electrician') or p.trade_type ilike '%electric%'
        then '/media/electrical-hero-animation.mp4'
      when p.niche = 'hvac' or p.trade_type ilike '%hvac%' or p.trade_type ilike '%furnace%'
        then '/media/hvac-default-hero-anmation.mp4'
      when p.niche in ('auto_repair', 'auto', 'mechanic') or p.trade_type ilike '%auto%' or p.trade_type ilike '%mechanic%'
        then '/media/auto-mechanic-default-hero.mp4'
      when p.niche in ('fishing_guide', 'fishing') or p.trade_type ilike '%fish%'
        then '/media/fishing-default-hero.mp4'
      when p.niche in ('hunting_guide', 'hunting') or p.trade_type ilike '%hunt%'
        then '/media/hunting-guide-default.mp4'
      when p.niche = 'barber' or p.trade_type ilike '%barber%'
        then '/media/barber-default-hero-animation.mp4'
      when p.niche = 'tattoo' or p.trade_type ilike '%tattoo%'
        then '/media/tattoo-shop-default-hero.mp4'
      when p.niche in ('beauty_salon', 'beauty-salon') or p.trade_type ilike '%beauty%' or p.trade_type ilike '%salon%'
        then '/media/beauty-salon-default-hero.mp4'
      else '/media/axio-plumber-hero.mp4'
    end,
    visual_mode = case when coalesce(nullif(p.visual_mode, ''), '') = '' then 'sample_loop' else p.visual_mode end,
    visual_status = case when coalesce(nullif(p.visual_status, ''), '') = '' then 'unverified' else p.visual_status end,
    hero_routed_at = now()
  from batch
  where p.id = batch.id
`;

const pool = new pg.Pool(pgPoolOptions(databaseUrl));

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryablePgError(err) {
  const msg = String(err?.message ?? err ?? "").toLowerCase();
  const code = String(err?.code ?? "");
  return (
    msg.includes("connection terminated") ||
    msg.includes("connection timeout") ||
    msg.includes("statement timeout") ||
    msg.includes("query read timeout") ||
    msg.includes("server closed the connection") ||
    msg.includes("socket hang up") ||
    code === "ECONNRESET" ||
    code === "ETIMEDOUT" ||
    code === "ECONNREFUSED" ||
    code === "57P01" ||
    code === "08006" ||
    code === "08003" ||
    code === "53300"
  );
}

async function withFreshClient(run) {
  const client = await pool.connect();
  try {
    await client.query("SET statement_timeout = 0");
    await client.query("SET lock_timeout = 0");
    return await run(client);
  } finally {
    client.release();
  }
}

async function queryWithRetry(sql, label) {
  for (let attempt = 1; attempt <= MAX_RETRY_ATTEMPTS; attempt += 1) {
    try {
      return await withFreshClient((client) => client.query(sql));
    } catch (err) {
      if (!isRetryablePgError(err)) throw err;
      const detail = err instanceof Error ? err.message : String(err);
      process.stderr.write(
        `[hero-sql] ${label}: retry ${attempt} after disconnect/timeout — ${detail}\n`,
      );
      await sleep(RETRY_WAIT_MS);
    }
  }
  throw new Error(`[hero-sql] ${label}: exceeded ${MAX_RETRY_ATTEMPTS} retries`);
}

async function countUnrouted() {
  const res = await queryWithRetry(
    `select count(*)::bigint as n from preloaded_leads where ${UNROUTED}`,
    "count unrouted",
  );
  return BigInt(res.rows[0]?.n ?? 0);
}

async function batchUpdateUntilEmpty(sql, stepName) {
  let total = 0;
  for (let round = 0; round < MAX_RETRY_ATTEMPTS; round += 1) {
    const res = await queryWithRetry(sql, `${stepName} batch ${round}`);
    const n = res.rowCount ?? 0;
    total += n;
    if (n === 0) break;
    if (round % 20 === 0) {
      process.stdout.write(`[hero-sql] ${stepName} +${n} (total ${total})\n`);
    }
  }
  return total;
}

try {
  const before = await countUnrouted();
  console.log("[hero-sql] unrouted before:", before.toString());
  console.log(`[hero-sql] batch size ${BATCH}, statement_timeout=0 per connection`);

  let step1Total = 0;
  let step2Total = 0;
  let pass = 0;

  while (true) {
    pass += 1;
    const unroutedAtPass = await countUnrouted();
    if (unroutedAtPass === 0n) {
      console.log("[hero-sql] all rows routed.");
      break;
    }

    process.stdout.write(`[hero-sql] pass ${pass}, unrouted ${unroutedAtPass}\n`);

    const s1 = await batchUpdateUntilEmpty(STEP1_SQL, "step1 needs_axiom_recreation");
    step1Total += s1;
    const s2 = await batchUpdateUntilEmpty(STEP2_SQL, "step2 auto_default_ready");
    step2Total += s2;

    const unroutedAfter = await countUnrouted();
    if (unroutedAfter === 0n) {
      console.log("[hero-sql] all rows routed.");
      break;
    }
    if (s1 === 0 && s2 === 0 && unroutedAfter >= unroutedAtPass) {
      console.error(
        `[hero-sql] stuck: ${unroutedAfter} unrouted rows unchanged after pass ${pass}.`,
      );
      process.exitCode = 1;
      break;
    }
  }

  console.log("[hero-sql] step1 needs_axiom_recreation total:", step1Total);
  console.log("[hero-sql] step2 auto_default_ready total:", step2Total);

  const totals = await queryWithRetry(
    `
    select coalesce(nullif(btrim(hero_status), ''), 'unrouted') as hero_status, count(*)::bigint as n
    from preloaded_leads group by 1 order by 1
    `,
    "global totals",
  );
  console.log("\n[hero-sql] GLOBAL:");
  for (const row of totals.rows) console.log(`  ${row.hero_status}: ${row.n}`);

  const pivot = await queryWithRetry(
    `
    select
      coalesce(nullif(btrim(niche), ''), nullif(btrim(trade_type), ''), 'unknown') as niche,
      count(*) filter (where hero_status = 'auto_default_ready')::bigint as auto_default_ready,
      count(*) filter (where hero_status = 'needs_axiom_recreation')::bigint as needs_axiom_recreation,
      count(*) filter (where hero_status = 'custom_axiom_uploaded')::bigint as custom_axiom_uploaded,
      count(*) filter (where ${UNROUTED})::bigint as unrouted
    from preloaded_leads
    group by 1
    order by niche
    `,
    "niche pivot",
  );
  console.log("\n[hero-sql] BY_NICHE PIVOT:");
  for (const row of pivot.rows) {
    console.log(
      `  ${row.niche}: auto=${row.auto_default_ready} makeover=${row.needs_axiom_recreation} custom=${row.custom_axiom_uploaded} unrouted=${row.unrouted}`,
    );
  }
} finally {
  await pool.end();
}