-- 4-digit admin PIN lockout counters, plus proof-photo content hashes for re-upload dedupe.

alter table if exists shops
  add column if not exists admin_pin_fail_count integer not null default 0;

alter table if exists shops
  add column if not exists admin_pin_locked_until timestamptz;

alter table if exists portfolio_items
  add column if not exists content_hash text;

create index if not exists portfolio_shop_content_hash_idx
  on portfolio_items (shop_id, content_hash)
  where content_hash is not null;
