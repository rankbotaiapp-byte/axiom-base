#!/usr/bin/env node
/**
 * Bulk SQL hero routing (mirrors classifyLeadHeroRoute Path A/B) for all unrouted rows.
 */
import { config as loadDotenv } from "dotenv";
import pg from "pg";
import { collectDatabaseUrls, pgPoolOptions, preferIpv4DatabaseUrl } from "./migrate-url.mjs";

loadDotenv({ path: ".env.local" });
loadDotenv({ path: ".env" });

const databaseUrl = preferIpv4DatabaseUrl(collectDatabaseUrls());
if (!databaseUrl) {
  console.error("[sql-backfill] DATABASE_URL missing");
  process.exit(1);
}

const STOCK_HERO = `
  btrim(coalesce(hero_image_url, '')) = ''
  or hero_image_url like '/media/axio-plumber-hero%'
  or hero_image_url like '/media/plumbing-emergency-hero%'
  or hero_image_url like '/media/infrastructure-hero-animation%'
  or hero_image_url like '/media/electrical-default-hero%'
  or hero_image_url like '/media/electrical-hero-animation%'
  or hero_image_url like '/media/fishing-hero%'
  or hero_image_url like '/media/hunting-hero%'
`;

const SQL = `
update preloaded_leads as p
set
  hero_status = case when needs_makeover then 'needs_axiom_recreation' else 'auto_default_ready' end,
  outreach_status = case when needs_makeover then 'held' else 'ready_to_fire' end,
  hero_video_url = case
    when not needs_makeover
      and btrim(coalesce(p.hero_video_url, '')) = ''
      then case
        when p.niche in ('electrical', 'electrician')
          or p.trade_type ilike '%electric%'
          then '/media/electrical-hero-animation.mp4'
        when p.niche in ('fishing_guide', 'guide', 'hunting', 'hunting_guide')
          or p.trade_type ilike '%fish%'
          then '/media/fishing-hero.mp4'
        when p.trade_type ilike '%hunt%'
          then '/media/hunting-hero.mp4'
        when p.niche = 'electrical' or p.trade_type ilike '%electric%'
          then '/media/infrastructure-hero-animation.mp4'
        else '/media/axio-plumber-hero.mp4'
      end
    else p.hero_video_url
  end,
  visual_mode = case when not needs_makeover then 'sample_loop' else coalesce(nullif(p.visual_mode, ''), 'sample_loop') end,
  visual_status = case when not needs_makeover then 'unverified' else coalesce(nullif(p.visual_status, ''), 'unverified') end,
  hero_routed_at = now()
from (
  select
    id,
    (
      coalesce(jsonb_array_length(dataset_images), 0) > 0
      or (not (${STOCK_HERO}) and btrim(coalesce(hero_image_url, '')) <> '')
      or btrim(coalesce(shop_id::text, '')) <> ''
      or claimed is true
      or (length(btrim(coalesce(website, ''))) > 6 and coalesce(has_website, true))
    ) as needs_makeover
  from preloaded_leads
  where coalesce(hero_status, '') = ''
    and coalesce(hero_status, '') <> 'custom_axiom_uploaded'
    and not (visual_mode = 'custom_hero' and visual_status = 'approved')
) as src
where p.id = src.id;
`;

const pool = new pg.Pool(pgPoolOptions(databaseUrl));
const client = await pool.connect();
try {
  await client.query("set statement_timeout = 0");
  const before = await client.query(
    `select count(*)::bigint as n from preloaded_leads where coalesce(hero_status,'') = ''`,
  );
  console.log("[sql-backfill] unrouted before:", before.rows[0]?.n);
  const started = Date.now();
  const res = await client.query(SQL);
  console.log("[sql-backfill] updated rows:", res.rowCount, "ms:", Date.now() - started);
  const after = await client.query(
    `select coalesce(nullif(hero_status,''),'unrouted') as s, count(*)::bigint as n
     from preloaded_leads group by 1 order by 1`,
  );
  console.log("[sql-backfill] totals:", after.rows);
} finally {
  client.release();
  await pool.end();
}