#!/usr/bin/env node
import { config as loadDotenv } from "dotenv";
import pg from "pg";
import { collectDatabaseUrls, pgPoolOptions, preferIpv4DatabaseUrl } from "./migrate-url.mjs";

loadDotenv({ path: ".env.local" });
loadDotenv({ path: ".env" });

const pids = process.argv.slice(2).map((x) => Number(x)).filter((n) => Number.isFinite(n) && n > 0);
if (pids.length === 0) {
  console.error("Usage: node scripts/terminate-pg-backends.mjs <pid> [pid...]");
  process.exit(1);
}

const urls = collectDatabaseUrls();
const direct =
  process.env.DIRECT_URL?.trim() ||
  process.env.POSTGRES_URL_NON_POOLING?.trim() ||
  urls.find((u) => /db\.[a-z0-9]+\.supabase\.co/i.test(u)) ||
  "";
const pooled = preferIpv4DatabaseUrl(urls);
const candidates = [...new Set([direct, pooled, ...urls].filter(Boolean))];

let lastErr = null;
for (const url of candidates) {
  const pool = new pg.Pool(pgPoolOptions(preferIpv4DatabaseUrl([url]) || url));
  const client = await pool.connect();
  try {
    for (const pid of pids) {
      try {
        const r = await client.query("SELECT pg_terminate_backend($1::int) AS terminated", [pid]);
        console.log(`[${new URL(url).hostname}] pid ${pid}:`, r.rows[0]?.terminated);
      } catch (err) {
        console.log(`[${new URL(url).hostname}] pid ${pid} failed:`, err instanceof Error ? err.message : err);
        lastErr = err;
      }
    }
    await client.release();
    await pool.end();
    process.exit(0);
  } catch (err) {
    lastErr = err;
    await client.release().catch(() => undefined);
    await pool.end().catch(() => undefined);
  }
}

console.error("All connection attempts failed.", lastErr instanceof Error ? lastErr.message : lastErr);
console.error("Run SELECT pg_terminate_backend(...) in Supabase SQL Editor (direct Postgres), not the pooler.");
process.exit(1);