-- Tenant shop-owner admin password (optional gate on /[slug]/admin and /t/[slug]/admin).

alter table if exists shops
  add column if not exists admin_password_hash text;

alter table if exists shops
  add column if not exists admin_password_set_at timestamptz;

create index if not exists shops_admin_password_set_idx
  on shops (slug)
  where admin_password_hash is not null;