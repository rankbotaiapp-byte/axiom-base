-- Weekly demand radar, magic-link approval tokens, and review escalation fields.
-- Mirror of migrations/0119_demand_radar_and_weekly_approval.sql

create table if not exists local_demand_signals (
  id             text primary key,
  zip_code       text not null default '',
  niche          text not null default 'plumbing',
  signal_type    text not null default 'seasonal'
                   check (signal_type in ('weather', 'seasonal', 'holiday', 'manual')),
  headline       text not null default '',
  summary        text not null default '',
  urgency_score  integer not null default 0,
  expires_at     timestamptz,
  created_at     timestamptz not null default now()
);

create index if not exists local_demand_signals_zip_idx
  on local_demand_signals (zip_code, niche, created_at desc);

alter table if exists autopilot_proposals
  add column if not exists demand_signal_id text;
alter table if exists autopilot_proposals
  add column if not exists scheduled_for timestamptz;
alter table if exists autopilot_proposals
  add column if not exists seasonal_theme text not null default '';
alter table if exists autopilot_proposals
  add column if not exists source_video_hash text not null default '';
alter table if exists autopilot_proposals
  add column if not exists approval_token text not null default '';

create index if not exists autopilot_proposals_approval_token_idx
  on autopilot_proposals (approval_token)
  where approval_token <> '';

alter table if exists shop_social_posts
  add column if not exists demand_signal_id text;
alter table if exists shop_social_posts
  add column if not exists scheduled_for timestamptz;
alter table if exists shop_social_posts
  add column if not exists seasonal_theme text not null default '';
alter table if exists shop_social_posts
  add column if not exists source_video_hash text not null default '';
alter table if exists shop_social_posts
  add column if not exists approval_token text not null default '';

create unique index if not exists shop_social_posts_hash_pending_idx
  on shop_social_posts (shop_id, source_video_hash)
  where source_video_hash <> '' and status in ('draft', 'pending_approval');

create index if not exists shop_social_posts_approval_token_idx
  on shop_social_posts (approval_token)
  where approval_token <> '';

alter table if exists shop_social_inbox
  add column if not exists star_rating integer;
alter table if exists shop_social_inbox
  add column if not exists escalated_at timestamptz;
