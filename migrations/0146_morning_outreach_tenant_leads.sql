-- Morning outreach queue on tenant_leads (master desk). B2B rows use tenant_slug axiom-morning.

create table if not exists tenant_leads (
  id                uuid primary key default gen_random_uuid(),
  tenant_slug       text not null,
  business_name     text not null default '',
  category          text not null default '',
  phone             text,
  email             text,
  status            text not null default 'new',
  lead_slug         text,
  prospect_id       uuid,
  consumer_contact  text not null default '',
  note              text not null default '',
  scanned_on        date,
  niche             text not null default '',
  city              text not null default '',
  sms_opt_in        boolean not null default false,
  phone_line        text not null default '',
  contacted_at      timestamptz,
  created_at        timestamptz not null default now()
);

alter table tenant_leads add column if not exists sms_opt_in boolean not null default false;
alter table tenant_leads add column if not exists phone_line text not null default '';
alter table tenant_leads add column if not exists lead_slug text;
alter table tenant_leads add column if not exists contacted_at timestamptz;
alter table tenant_leads add column if not exists recommended_channel text
  check (recommended_channel is null or recommended_channel in ('email', 'sms', 'skip'));
alter table tenant_leads add column if not exists channel_reason text;
alter table tenant_leads add column if not exists outreach_batch_date date;

create unique index if not exists tenant_leads_morning_lead_slug_idx
  on tenant_leads (tenant_slug, lead_slug)
  where lead_slug is not null and btrim(lead_slug) <> '';

create index if not exists tenant_leads_morning_batch_idx
  on tenant_leads (tenant_slug, outreach_batch_date, recommended_channel)
  where status = 'new';

alter table tenant_leads enable row level security;