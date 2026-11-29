-- Platform guards: dead-letter log, simulated/test-run tagging, live-metric filters.

create table if not exists axiom_dead_letters (
  id            text primary key,
  source        text not null default '',
  reason        text not null default '',
  payload       jsonb not null default '{}'::jsonb,
  test_run_id   text not null default '',
  created_at    timestamptz not null default now()
);

create index if not exists axiom_dead_letters_created_idx
  on axiom_dead_letters (created_at desc);

create index if not exists axiom_dead_letters_run_idx
  on axiom_dead_letters (test_run_id)
  where test_run_id <> '';

alter table if exists shops
  add column if not exists test_run_id text not null default '';

alter table if exists appointments
  add column if not exists test_run_id text not null default '';

alter table if exists shop_quotes
  add column if not exists is_simulated boolean not null default false;

alter table if exists shop_quotes
  add column if not exists test_run_id text not null default '';

alter table if exists lead_funnel_events
  add column if not exists is_simulated boolean not null default false;

alter table if exists lead_funnel_events
  add column if not exists test_run_id text not null default '';
