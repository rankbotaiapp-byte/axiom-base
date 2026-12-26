-- Closed-loop revenue & distribution (approval-gated publishing). Outside 0133–0140.

alter table if exists shop_social_posts
  add column if not exists approval_state text not null default 'draft',
  add column if not exists media_qa_passed boolean not null default false,
  add column if not exists ad_spend_cap_cents integer not null default 0,
  add column if not exists situation_tag text not null default '',
  add column if not exists channel text not null default '',
  add column if not exists campaign_id text not null default '';

alter table if exists shop_social_posts drop constraint if exists shop_social_posts_approval_state_check;
alter table if exists shop_social_posts
  add constraint shop_social_posts_approval_state_check
  check (approval_state in ('draft', 'approved', 'published', 'blocked'));

update shop_social_posts
set approval_state = 'published'
where approval_state = 'draft' and lower(coalesce(status, '')) in ('sent', 'delivered', 'posted', 'complete');

update shop_social_posts
set approval_state = 'approved', media_qa_passed = true
where approval_state = 'draft' and lower(coalesce(status, '')) in ('queued', 'approved', 'pending_approval');

create index if not exists shop_social_posts_approval_queue_idx
  on shop_social_posts (shop_id, approval_state, media_qa_passed, created_at desc);

alter table if exists outreach_queue
  add column if not exists approval_state text not null default 'draft',
  add column if not exists media_qa_passed boolean not null default false,
  add column if not exists situation_tag text not null default '';

alter table if exists outreach_queue drop constraint if exists outreach_queue_approval_state_check;
alter table if exists outreach_queue
  add constraint outreach_queue_approval_state_check
  check (approval_state in ('draft', 'approved', 'published', 'blocked'));

create index if not exists outreach_queue_approval_draft_idx
  on outreach_queue (approval_state, status, scheduled_for)
  where approval_state = 'draft' or status = 'draft';