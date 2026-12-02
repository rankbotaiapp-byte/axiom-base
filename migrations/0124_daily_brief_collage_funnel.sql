-- Pass 2: daily area/niche brief cache, collage tile usage + cooldowns,
-- owner-entered competitor offers, and funnel/CTA tags on staged drafts.

-- One brief per (region, niche, date). payload = DailyBrief JSON.
create table if not exists daily_briefs (
  cache_key   text primary key,
  region      text not null,
  niche       text not null,
  brief_date  date not null,
  payload     jsonb not null,
  created_at  timestamptz not null default now()
);
create index if not exists daily_briefs_date_idx on daily_briefs (brief_date desc);
alter table daily_briefs enable row level security;

-- Which grid cell each shop used and when (cooldowns read the last 60 days).
create table if not exists collage_tile_usage (
  id          text primary key,
  scope       text not null,          -- shop id
  tile_id     text not null,
  funnel      text not null default '',
  post_id     text not null default '',
  used_at     timestamptz not null default now()
);
create index if not exists collage_tile_usage_scope_idx on collage_tile_usage (scope, used_at desc);
alter table collage_tile_usage enable row level security;

-- Public offers a person actually saw (owner or desk entered). Never scraped or invented.
create table if not exists local_competitor_offers (
  id           text primary key,
  region       text not null,          -- e.g. OR or OR-975
  niche        text not null,
  competitor   text not null default '',
  offer        text not null,
  observed_on  date not null default current_date,
  expires_on   date,
  created_at   timestamptz not null default now()
);
create index if not exists local_competitor_offers_region_idx on local_competitor_offers (region, niche, observed_on desc);
alter table local_competitor_offers enable row level security;

-- Funnel + CTA + tile on every staged draft (status stays pending_approval -> approved).
alter table if exists shop_social_posts add column if not exists funnel text not null default '';
alter table if exists shop_social_posts add column if not exists cta_kind text not null default '';
alter table if exists shop_social_posts add column if not exists cta_label text not null default '';
alter table if exists shop_social_posts add column if not exists cta_url text not null default '';
alter table if exists shop_social_posts add column if not exists tile_id text not null default '';
alter table if exists shop_social_posts add column if not exists image_url text not null default '';
alter table if exists shop_social_posts add column if not exists brief_key text not null default '';

do $$
begin
  if exists (select 1 from information_schema.tables where table_name = 'shop_social_posts')
     and not exists (select 1 from pg_constraint where conname = 'shop_social_posts_funnel_check') then
    alter table shop_social_posts add constraint shop_social_posts_funnel_check
      check (funnel in ('', 'emergency', 'seasonal_holiday', 'proof_quote', 'counter_competitor'));
  end if;
end $$;

create unique index if not exists shop_social_posts_brief_once_idx
  on shop_social_posts (shop_id, brief_key)
  where brief_key <> '';
