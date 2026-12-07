#!/usr/bin/env node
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
  console.error("[verify-hero] DATABASE_URL is not set.");
  process.exit(1);
}

const pool = new pg.Pool(pgPoolOptions(databaseUrl));
const client = await pool.connect();
try {
  const mig = await client.query(
    `select name, applied_at from _migrations where name = '0124_lead_hero_routing.sql'`,
  );
  console.log("[verify-hero] _migrations:", mig.rows.length ? mig.rows[0] : "NOT RECORDED");

  const cols = await client.query(`
    select column_name, data_type
    from information_schema.columns
    where table_schema = 'public' and table_name = 'preloaded_leads'
      and column_name in ('hero_status', 'outreach_status', 'custom_hero_url', 'hero_routed_at')
    order by column_name
  `);
  console.log("[verify-hero] Columns:", cols.rows.map((r) => r.column_name).join(", ") || "MISSING");

  const idx = await client.query(`
    select indexname from pg_indexes
    where tablename = 'preloaded_leads'
      and indexname like 'idx_preloaded_leads_%hero%'
       or (tablename = 'preloaded_leads' and indexname like 'idx_preloaded_leads_browse%')
       or (tablename = 'preloaded_leads' and indexname like 'idx_preloaded_leads_outreach%')
       or (tablename = 'preloaded_leads' and indexname like 'idx_preloaded_leads_city%')
       or (tablename = 'preloaded_leads' and indexname like 'idx_preloaded_leads_contact_phone%')
    order by indexname
  `);
  console.log("[verify-hero] Indexes:");
  for (const row of idx.rows) console.log(`  ${row.indexname}`);

  const probe = await client.query(
    `select hero_status, outreach_status, custom_hero_url, hero_routed_at from preloaded_leads limit 1`,
  );
  console.log("[verify-hero] Sample row probe: ok", probe.rows.length >= 0);
} finally {
  client.release();
  await pool.end();
}