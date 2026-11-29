-- Autonomous master watchdog: per-subsystem incidents for self-healing ops.
-- shops.id is text (shop_*), so shop_id is text; incident ids are uuid.

create table if not exists watchdog_incidents (
  id uuid primary key default gen_random_uuid(),
  shop_id text null,
  subsystem text not null,
  severity text not null,
  diagnosis_code text not null,
  summary text not null,
  remediation_tier int not null,
  action_taken text not null,
  status text not null default 'open',
  owner_magic_token text null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  resolved_at timestamptz null
);

create unique index if not exists watchdog_incidents_open_fingerprint_idx
  on watchdog_incidents (coalesce(shop_id, ''), subsystem, diagnosis_code)
  where status = 'open';

create index if not exists watchdog_incidents_created_idx
  on watchdog_incidents (created_at desc);

create index if not exists watchdog_incidents_status_tier_idx
  on watchdog_incidents (status, remediation_tier, created_at desc);

create index if not exists watchdog_incidents_shop_idx
  on watchdog_incidents (shop_id, created_at desc)
  where shop_id is not null;

alter table if exists watchdog_incidents enable row level security;
