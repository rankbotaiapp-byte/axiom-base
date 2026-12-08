-- Gear Guardian operating account, vendor runway credits, and treasury ledger.

create table if not exists gear_guardian_treasury (
  id                        text primary key default 'platform',
  gear_guardian_operating_balance_cents integer not null default 0,
  updated_at                timestamptz not null default now()
);

insert into gear_guardian_treasury (id)
values ('platform')
on conflict (id) do nothing;

create table if not exists vendor_runway_accounts (
  vendor_id                 text primary key,
  credit_balance_usd        numeric(12, 2) not null default 0,
  monthly_minimum_usd       numeric(12, 2) not null default 0,
  next_renewal_date         date,
  last_invoice_paid_at      timestamptz,
  updated_at                timestamptz not null default now()
);

insert into vendor_runway_accounts (vendor_id, monthly_minimum_usd, credit_balance_usd)
values
  ('twilio', 25, 0),
  ('replicate', 20, 0),
  ('supabase', 25, 0),
  ('vercel', 20, 0),
  ('zernio', 15, 0),
  ('resend', 10, 0),
  ('stripe', 50, 0)
on conflict (vendor_id) do nothing;

create table if not exists treasury_ledger (
  id            text primary key,
  direction     text not null check (direction in ('in', 'out')),
  amount_cents  integer not null check (amount_cents >= 0),
  category      text not null default 'other',
  label         text not null default '',
  vendor_id     text,
  stripe_ref    text not null default '',
  meta          jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now()
);

create index if not exists treasury_ledger_created_idx
  on treasury_ledger (created_at desc);

alter table gear_guardian_treasury enable row level security;
alter table vendor_runway_accounts enable row level security;
alter table treasury_ledger enable row level security;