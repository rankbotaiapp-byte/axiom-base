-- Persist storefront funnel attribution on confirmed booking rows.

alter table if exists appointments
  add column if not exists attribution_json jsonb not null default '{}'::jsonb;

alter table if exists appointment_requests
  add column if not exists attribution_json jsonb not null default '{}'::jsonb;

create index if not exists appointments_attribution_post_idx
  on appointments (shop_id, ((attribution_json->>'post_id')), created_at desc);

create index if not exists appointments_attribution_service_idx
  on appointments (shop_id, ((attribution_json->>'service_id')), created_at desc);