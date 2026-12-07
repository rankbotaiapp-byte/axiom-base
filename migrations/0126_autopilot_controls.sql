-- Master desk runtime feature switches (single global row).

create table if not exists autopilot_controls (
  id                      text primary key default 'global',
  axiom_brand_autopilot   boolean not null default true,
  collage_auto_crop       boolean not null default true,
  concierge_widget        boolean not null default true,
  exit_intent_checkin     boolean not null default true,
  emergency_photo_triage  boolean not null default true,
  updated_at              timestamptz not null default now()
);

insert into autopilot_controls (id)
values ('global')
on conflict (id) do nothing;