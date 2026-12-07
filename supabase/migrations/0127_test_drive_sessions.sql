-- Owner dispatch test-drive (15s preview SMS). Never triggers real billing graduation.

create table if not exists test_drive_sessions (
  id                text primary key,
  shop_id           text references shops(id) on delete cascade,
  shop_slug         text not null,
  owner_phone       text not null,
  niche             text not null default '',
  status            text not null default 'sent'
                    check (status in ('sent', 'booked', 'expired')),
  message_kind      text not null default 'owner_test_drive',
  is_simulated      boolean not null default true,
  scenario          text not null default '',
  created_at        timestamptz not null default now(),
  booked_at         timestamptz
);

create index if not exists test_drive_sessions_phone_created_idx
  on test_drive_sessions (owner_phone, created_at desc);

create index if not exists test_drive_sessions_slug_created_idx
  on test_drive_sessions (shop_slug, created_at desc);