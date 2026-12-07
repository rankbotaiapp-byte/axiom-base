#!/usr/bin/env node
import { config as loadDotenv } from "dotenv";
import pg from "pg";
import { collectDatabaseUrls, pgPoolOptions, preferIpv4DatabaseUrl } from "./migrate-url.mjs";

loadDotenv({ path: ".env.local" });
loadDotenv({ path: ".env" });

const databaseUrl = preferIpv4DatabaseUrl(collectDatabaseUrls());
if (!databaseUrl) {
  console.error("DATABASE_URL missing");
  process.exit(1);
}

const client = await new pg.Pool(pgPoolOptions(databaseUrl)).connect();
try {
  const res = await client.query(`
    SELECT pid, state, wait_event_type, now() - query_start AS duration, left(query, 120) AS query
    FROM pg_stat_activity
    WHERE query ILIKE '%preloaded_leads%'
      AND pid <> pg_backend_pid()
    ORDER BY query_start NULLS LAST
  `);
  if (res.rows.length === 0) {
    console.log("No other sessions running queries mentioning preloaded_leads.");
  } else {
    console.table(
      res.rows.map((row) => ({
        pid: row.pid,
        state: row.state,
        wait: row.wait_event_type ?? "",
        duration: row.duration ?? "",
        query: row.query ?? "",
      })),
    );
  }
} finally {
  client.release();
  process.exit(0);
}