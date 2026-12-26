-- Daily proof-of-work: capture time, today/tomorrow schedule, and consume stamp.

alter table if exists portfolio_items
  add column if not exists taken_at timestamptz;
alter table if exists portfolio_items
  add column if not exists scheduled_for date;
alter table if exists portfolio_items
  add column if not exists used_at timestamptz;

-- Owner camera uploads may land before a staff row exists.
alter table if exists portfolio_items
  alter column employee_id drop not null;

create index if not exists portfolio_shop_schedule_idx
  on portfolio_items (shop_id, scheduled_for, used_at, created_at desc);

create index if not exists portfolio_shop_fresh_idx
  on portfolio_items (shop_id, used_at, taken_at desc, created_at desc);
