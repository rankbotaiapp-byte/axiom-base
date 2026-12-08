-- Cash-settled Social Autopilot + Zernio profile guardrails (Supabase tenants).

alter table if exists public.tenants
  add column if not exists social_autopilot_enabled boolean not null default false,
  add column if not exists social_billing_status text not null default 'trial_locked'
    check (social_billing_status in ('trial_locked', 'funded', 'past_due', 'paused')),
  add column if not exists zernio_profile_ids jsonb not null default '[]'::jsonb,
  add column if not exists social_max_profiles integer not null default 3,
  add column if not exists social_monthly_post_quota integer not null default 16,
  add column if not exists social_posts_used_this_cycle integer not null default 0;

create table if not exists public.platform_guardrails (
  id integer primary key default 1 check (id = 1),
  allow_new_zernio_profiles boolean not null default false,
  allow_outbound_social_publish boolean not null default false,
  max_funded_social_tenants integer not null default 5,
  updated_at timestamptz not null default now()
);

insert into public.platform_guardrails (id)
values (1)
on conflict (id) do nothing;

alter table public.platform_guardrails enable row level security;