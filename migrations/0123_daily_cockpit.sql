-- Daily Outreach & Hero Upgrade Cockpit (/master).
-- cockpit_leads: today's warm-up batch, each lead's hero source/upgrade, and the
--   per-lead approval gate. The trickle (Flip to Live -> Load Trickle -> LIVE TO FIRE)
--   only ever selects approved, not-yet-emailed rows from here.
-- sms_opt_ins: the only list automated SMS may go to (hard block for everyone else).
-- content_drafts: B2B marketing drafts; auto_approve is pinned false by a check.

create table if not exists cockpit_leads (
  lead_slug    text primary key,
  batch_date   date not null default ((now() at time zone 'America/Los_Angeles')::date),
  source_url   text not null default '',
  source_kind  text not null default '' check (source_kind in ('', 'web', 'upload', 'dataset')),
  hero_url     text not null default '',
  hero_status  text not null default 'none' check (hero_status in ('none', 'ready', 'failed')),
  hero_detail  text not null default '',
  approved     boolean not null default false,
  approved_at  timestamptz,
  emailed_at   timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index if not exists cockpit_leads_batch_idx on cockpit_leads (batch_date desc, created_at asc);
create index if not exists cockpit_leads_ready_idx on cockpit_leads (approved, emailed_at);

alter table cockpit_leads enable row level security;

create table if not exists sms_opt_ins (
  phone_tail    text primary key check (phone_tail ~ '^[0-9]{10}$'),
  source        text not null default '',
  consented_at  timestamptz not null default now(),
  revoked_at    timestamptz
);

alter table sms_opt_ins enable row level security;

create table if not exists content_drafts (
  id            text primary key,
  title         text not null,
  body          text not null,
  channel       text not null default 'linkedin' check (channel in ('linkedin', 'facebook', 'email')),
  status        text not null default 'pending' check (status in ('pending', 'published', 'rejected')),
  auto_approve  boolean not null default false check (auto_approve = false),
  created_at    timestamptz not null default now(),
  decided_at    timestamptz
);

create index if not exists content_drafts_status_idx on content_drafts (status, created_at desc);

alter table content_drafts enable row level security;
