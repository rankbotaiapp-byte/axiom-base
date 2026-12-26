-- Fast /master Zone 4 pill counts (one row, refreshed by app or manual SQL).
create table if not exists axiom_carousel_niche_counts (
  id int primary key default 1 check (id = 1),
  refreshed_at timestamptz not null default now(),
  hvac int not null default 0,
  barber int not null default 0,
  auto_repair int not null default 0,
  tattoo int not null default 0,
  plumbing int not null default 0,
  electrical int not null default 0,
  fishing_guide int not null default 0,
  hunting_guide int not null default 0,
  generic_guide_fallback int not null default 0
);

comment on table axiom_carousel_niche_counts is
  'Cached unclaimed counts for /master niche puller pills. Refresh via app (60s TTL) or REFRESH script in Supabase SQL editor.';