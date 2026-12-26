-- Per-lead hero overrides for /master upgrades + landing /t/[slug] previews (additive).

alter table if exists preloaded_leads
  add column if not exists custom_hero_image_url text,
  add column if not exists custom_hero_mp4_url text,
  add column if not exists hero_overlay_enabled boolean not null default true;

-- Mirror legacy custom_hero_url into split columns when empty.
update preloaded_leads
set
  custom_hero_mp4_url = coalesce(nullif(btrim(custom_hero_mp4_url), ''), btrim(custom_hero_url))
where custom_hero_url is not null
  and btrim(custom_hero_url) <> ''
  and lower(custom_hero_url) ~ '\.(mp4|webm)(\?|$)';

update preloaded_leads
set
  custom_hero_image_url = coalesce(nullif(btrim(custom_hero_image_url), ''), btrim(custom_hero_url))
where custom_hero_url is not null
  and btrim(custom_hero_url) <> ''
  and not (lower(custom_hero_url) ~ '\.(mp4|webm)(\?|$)');

create index if not exists idx_preloaded_leads_custom_hero_image
  on preloaded_leads ((btrim(custom_hero_image_url)))
  where btrim(coalesce(custom_hero_image_url, '')) <> '';

create index if not exists idx_preloaded_leads_custom_hero_mp4
  on preloaded_leads ((btrim(custom_hero_mp4_url)))
  where btrim(coalesce(custom_hero_mp4_url, '')) <> '';