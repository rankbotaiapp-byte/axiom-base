-- Per-employee SMS alert toggle and active flag for storefront + station desk.

alter table if exists employees
  add column if not exists sms_alerts_enabled boolean not null default true;

alter table if exists employees
  add column if not exists is_active boolean not null default true;

create index if not exists employees_shop_active_idx
  on employees (shop_id, is_active);