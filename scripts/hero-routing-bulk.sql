-- Bulk hero routing for preloaded_leads (schema: 0103 + 0124).
-- Run in Supabase SQL Editor with no concurrent backfill jobs.
-- Unrouted rows use hero_status = '' (not NULL).

SET statement_timeout = 0;
SET lock_timeout = 0;

-- 1. Path B: web images, real hero URLs, or storefront -> makeover + held
UPDATE preloaded_leads
SET
  hero_status = 'needs_axiom_recreation',
  outreach_status = 'held',
  hero_routed_at = NOW()
WHERE coalesce(nullif(btrim(hero_status), ''), '') = ''
  AND (
    coalesce(jsonb_array_length(dataset_images), 0) > 0
    OR (
      btrim(coalesce(hero_image_url, '')) <> ''
      AND hero_image_url NOT LIKE '/media/axio-plumber-hero%'
      AND hero_image_url NOT LIKE '/media/plumbing-emergency-hero%'
      AND hero_image_url NOT LIKE '/media/infrastructure-hero-animation%'
      AND hero_image_url NOT LIKE '/media/electrical-default-hero%'
      AND hero_image_url NOT LIKE '/media/electrical-hero-animation%'
      AND hero_image_url NOT LIKE '/media/hvac-default-hero%'
      AND hero_image_url NOT LIKE '/media/hvac-hero-animation%'
      AND hero_image_url NOT LIKE '/media/fishing-hero%'
      AND hero_image_url NOT LIKE '/media/hunting-hero%'
    )
    OR btrim(coalesce(shop_id::text, '')) <> ''
    OR claimed IS TRUE
    OR (length(btrim(coalesce(website, ''))) > 6 AND coalesce(has_website, TRUE))
  );

-- 2. Path A: everyone still unrouted -> auto default + ready_to_fire
UPDATE preloaded_leads
SET
  hero_status = 'auto_default_ready',
  outreach_status = CASE WHEN btrim(coalesce(outreach_status, '')) = '' THEN 'ready_to_fire' ELSE outreach_status END,
  hero_routed_at = NOW()
WHERE coalesce(nullif(btrim(hero_status), ''), '') = '';

-- 3. Verify (your query shape; niche may be empty — use trade_type fallback in app stats)
SELECT
  coalesce(nullif(btrim(niche), ''), nullif(btrim(trade_type), ''), 'unknown') AS niche,
  hero_status,
  COUNT(*) AS total
FROM preloaded_leads
GROUP BY 1, 2
ORDER BY total DESC;