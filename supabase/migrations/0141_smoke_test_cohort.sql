-- 5-shop Founder smoke cohort (plumbing/electrical). Not in 0133–0140 range.
alter table preloaded_leads
  add column if not exists smoke_test_batch text not null default '',
  add column if not exists media_qa_passed boolean not null default false,
  add column if not exists outreach_approved boolean not null default false,
  add column if not exists trial_started_at timestamptz,
  add column if not exists first_value_at timestamptz,
  add column if not exists converted_plan text not null default 'none';

alter table preloaded_leads drop constraint if exists preloaded_leads_converted_plan_check;
alter table preloaded_leads
  add constraint preloaded_leads_converted_plan_check
  check (converted_plan in ('none', '150_monthly', '1500_one_time'));

alter table preloaded_leads drop constraint if exists preloaded_leads_outreach_status_check;
alter table preloaded_leads
  add constraint preloaded_leads_outreach_status_check
  check (
    outreach_status = ''
    or outreach_status in ('ready_to_fire', 'queued', 'sent', 'held', 'replied', 'suppressed', 'draft')
  );

create index if not exists idx_preloaded_leads_smoke_batch
  on preloaded_leads (smoke_test_batch)
  where smoke_test_batch <> '';

alter table outreach_queue drop constraint if exists outreach_queue_status_check;
alter table outreach_queue
  add constraint outreach_queue_status_check
  check (status in ('pending', 'sent', 'failed', 'rate_limited', 'draft'));