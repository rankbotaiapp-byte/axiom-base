-- Plumber pre-send enrichment (additive): per-lead hero source/upgrade tracking,
-- the custom-vs-default hero switch the outreach card reads, lifecycle outreach
-- statuses, and the /master plumbing-only trickle toggle.

alter table if exists preloaded_leads
  add column if not exists source_image_url text not null default '',
  add column if not exists upgraded_hero_url text not null default '',
  add column if not exists hero_anim_url text not null default '',
  add column if not exists hero_mode text not null default 'default',
  add column if not exists enrichment_status text not null default 'pending',
  add column if not exists enrichment_detail text not null default '',
  add column if not exists enrichment_started_at timestamptz,
  add column if not exists enriched_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'preloaded_leads_hero_mode_check') then
    alter table preloaded_leads
      add constraint preloaded_leads_hero_mode_check
      check (hero_mode in ('custom', 'default'));
  end if;
end $$;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'preloaded_leads_enrichment_status_check') then
    alter table preloaded_leads
      add constraint preloaded_leads_enrichment_status_check
      check (enrichment_status in ('pending', 'enriched', 'fallback', 'failed'));
  end if;
end $$;

-- Widen 0124's outreach_status check: keep the desk's existing values, add the
-- lifecycle end states the trickle and webhooks now write.
alter table if exists preloaded_leads
  drop constraint if exists preloaded_leads_outreach_status_check;

alter table if exists preloaded_leads
  add constraint preloaded_leads_outreach_status_check
  check (
    outreach_status = ''
    or outreach_status in ('ready_to_fire', 'queued', 'sent', 'held', 'replied', 'suppressed')
  );

create index if not exists idx_preloaded_leads_enrichment_pending
  on preloaded_leads (enrichment_status, lead_slug)
  where enrichment_status = 'pending';

alter table if exists platform_runtime_settings
  add column if not exists plumbing_only boolean not null default true;
