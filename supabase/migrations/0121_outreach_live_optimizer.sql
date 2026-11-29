-- Live Outreach Mode, Trickle Batch Launcher, and Live Interaction Feed.
-- platform_runtime_settings is a single-row ('platform') switchboard the /master
-- desk flips at runtime. OUTREACH_MODE=live in env is still required for any
-- provider call; this row is the second key.

create table if not exists platform_runtime_settings (
  id                        text primary key default 'platform',
  outreach_live_mode        boolean not null default false,
  daily_trickle_cap         integer not null default 35
                              check (daily_trickle_cap between 0 and 500),
  trickle_interval_minutes  integer not null default 8
                              check (trickle_interval_minutes between 1 and 240),
  active_sequence_variant   text not null default 'a',
  live_armed_at             timestamptz,
  updated_at                timestamptz not null default now()
);

insert into platform_runtime_settings (id) values ('platform')
on conflict (id) do nothing;

alter table if exists platform_runtime_settings enable row level security;

create table if not exists outreach_interaction_events (
  id               text primary key,
  lead_id          text not null default '',
  business_name    text not null default '',
  niche            text not null default '',
  channel          text not null default ''
                     check (channel in ('', 'sms', 'email', 'web', 'voice', 'stripe')),
  variant_key      text not null default '',
  event_type       text not null
                     check (event_type in (
                       'sent', 'delivered', 'opened', 'clicked_demo', 'called_demo',
                       'replied', 'unlocked_1_dollar', 'bounced', 'unsubscribed'
                     )),
  payload_snippet  text not null default '',
  is_simulated     boolean not null default false,
  test_run_id      text not null default '',
  created_at       timestamptz not null default now()
);

create index if not exists outreach_interaction_events_created_idx
  on outreach_interaction_events (created_at desc);

create index if not exists outreach_interaction_events_lead_idx
  on outreach_interaction_events (lead_id, event_type, created_at desc);

create index if not exists outreach_interaction_events_run_idx
  on outreach_interaction_events (test_run_id)
  where test_run_id <> '';

alter table if exists outreach_interaction_events enable row level security;

-- Trickle rows carry their own copy, variant, and touch number.
alter table if exists outreach_queue add column if not exists subject text not null default '';
alter table if exists outreach_queue add column if not exists body text not null default '';
alter table if exists outreach_queue add column if not exists variant_key text not null default '';
alter table if exists outreach_queue add column if not exists touch_step integer not null default 1;

create index if not exists outreach_queue_campaign_idx
  on outreach_queue (campaign_id, status, scheduled_for);
