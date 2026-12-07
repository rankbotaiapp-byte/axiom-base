#!/usr/bin/env node
import { config as loadDotenv } from "dotenv";
import pg from "pg";
import { collectDatabaseUrls, pgPoolOptions, preferIpv4DatabaseUrl } from "./migrate-url.mjs";

loadDotenv({ path: ".env.local" });
loadDotenv({ path: ".env" });

const databaseUrl = preferIpv4DatabaseUrl(collectDatabaseUrls());
const pool = new pg.Pool(pgPoolOptions(databaseUrl));
const client = await pool.connect();
try {
  await client.query("set statement_timeout = '120s'");
  const totals = await client.query(`
    select coalesce(nullif(hero_status, ''), 'unrouted') as hero_status, count(*)::bigint as n
    from preloaded_leads group by 1 order by 1
  `);
  console.log("GLOBAL", JSON.stringify(totals.rows, null, 2));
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
    const n = Number(row.n);
    if (row.hero_status === "auto_default_ready") bucket.auto_default_ready = n;
    else if (row.hero_status === "needs_axiom_recreation") bucket.needs_axiom_recreation = n;
    else if (row.hero_status === "custom_axiom_uploaded") bucket.custom_axiom_uploaded = n;
    else if (row.hero_status === "unrouted") bucket.unrouted = n;
    map.set(niche, bucket);
  }
  console.log("BY_NICHE", JSON.stringify([...map.values()].sort((a, b) => a.niche.localeCompare(b.niche)), null, 2));
} finally {
  client.release();
  await pool.end();
}