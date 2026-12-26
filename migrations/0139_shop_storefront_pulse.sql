-- Owner desk live pulse: storefront views, tap-to-call, and service selections.

create table if not exists shop_storefront_pulse (
  id text primary key,
  shop_id text not null,
  slug text not null,
  kind text not null,
  tile_id text not null default '',
  utm_campaign text not null default '',
  post_id text not null default '',
  service text not null default '',
  is_simulated boolean not null default false,
  created_at timestamptz not null default now()
);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'shop_storefront_pulse_kind_check') then
    alter table shop_storefront_pulse
      add constraint shop_storefront_pulse_kind_check
      check (kind in ('view', 'tap_call', 'service_select'));
  end if;
end $$;

create index if not exists shop_storefront_pulse_shop_created_idx
  on shop_storefront_pulse (shop_id, created_at desc);

create index if not exists shop_storefront_pulse_shop_kind_idx
  on shop_storefront_pulse (shop_id, kind, created_at desc);

alter table if exists shop_storefront_pulse enable row level security;
