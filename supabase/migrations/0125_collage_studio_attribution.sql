-- Collage Autopilot: tile + sheet attribution on social drafts.

alter table if exists shop_social_posts
  add column if not exists tile_id text not null default '';
alter table if exists shop_social_posts
  add column if not exists collage_sheet_id text not null default '';

create index if not exists shop_social_posts_tile_idx
  on shop_social_posts (tile_id, created_at desc)
  where tile_id <> '';