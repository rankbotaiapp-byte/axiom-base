-- Dataset browser + zero-touch hero routing on preloaded_leads (additive).

alter table if exists preloaded_leads
  add column if not exists hero_status text not null default '';

alter table if exists preloaded_leads
  add column if not exists outreach_status text not null default '';

alter table if exists preloaded_leads
  add column if not exists custom_hero_url text not null default '';

alter table if exists preloaded_leads
  add column if not exists hero_routed_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'preloaded_leads_hero_status_check') then
    alter table preloaded_leads
      add constraint preloaded_leads_hero_status_check
      check (
        hero_status = ''
        or hero_status in ('auto_default_ready', 'needs_axiom_recreation', 'custom_axiom_uploaded')
      );
  end if;
end $$;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'preloaded_leads_outreach_status_check') then
    alter table preloaded_leads
      add constraint preloaded_leads_outreach_status_check
      check (
        outreach_status = ''
        or outreach_status in ('ready_to_fire', 'queued', 'sent', 'held')
      );
  end if;
end $$;

create index if not exists idx_preloaded_leads_browse_niche_state
  on preloaded_leads (niche, state, id);

create index if not exists idx_preloaded_leads_browse_trade_state
  on preloaded_leads (trade_type, state, id);

create index if not exists idx_preloaded_leads_hero_status
  on preloaded_leads (hero_status)
  where hero_status <> '';

create index if not exists idx_preloaded_leads_outreach_status
  on preloaded_leads (outreach_status)
  where outreach_status <> '';

create index if not exists idx_preloaded_leads_city_lower
  on preloaded_leads (lower(city));

create index if not exists idx_preloaded_leads_contact_phone_prefix
  on preloaded_leads (left(regexp_replace(contact_phone, '\D', '', 'g'), 3))
  where length(regexp_replace(contact_phone, '\D', '', 'g')) >= 10;