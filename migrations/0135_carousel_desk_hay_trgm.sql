-- Zone 4 /master carousel desk: trigram index so niche LIKE filters avoid 1M+ row seq scans.
-- Build can take a few minutes on large preloaded_leads; if local boot skips this file,
-- run: node scripts/build-carousel-desk-index.mjs

create extension if not exists pg_trgm;

create index if not exists idx_preloaded_leads_unclaimed_desk_hay_trgm
  on preloaded_leads using gin ((
    lower(
      coalesce(trade_type, '') || ' ' || coalesce(trade_label, '') || ' ' ||
      coalesce(business_name, '') || ' ' || coalesce(niche, '')
    )
  ) gin_trgm_ops)
  where claimed = false;

create index if not exists idx_preloaded_leads_unclaimed_prime_id
  on preloaded_leads (prime_score desc, id asc)
  where claimed = false;