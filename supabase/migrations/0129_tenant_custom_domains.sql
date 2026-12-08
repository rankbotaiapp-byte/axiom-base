-- Custom domains + slug redirect history for white-label storefronts.

alter table if exists public.tenants
  add column if not exists custom_domain text,
  add column if not exists custom_domain_verified boolean not null default false,
  add column if not exists previous_slugs text[] not null default '{}'::text[];

update public.tenants
set custom_domain = lower(btrim(custom_domain))
where custom_domain is not null;

create unique index if not exists tenants_custom_domain_unique_idx
  on public.tenants (custom_domain)
  where custom_domain is not null and custom_domain <> '';

create index if not exists tenants_previous_slugs_gin_idx
  on public.tenants using gin (previous_slugs);

create index if not exists tenants_custom_domain_lookup_idx
  on public.tenants (custom_domain)
  where custom_domain is not null;