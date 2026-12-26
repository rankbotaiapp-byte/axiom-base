import "server-only";
import { GUIDE_EXPLICIT_FISHING_PG, GUIDE_EXPLICIT_HUNTING_PG } from "./guide-service-classify";

const HAY = `lower(coalesce(trade_type,'') || ' ' || coalesce(trade_label,'') || ' ' || coalesce(business_name,'') || ' ' || coalesce(niche,''))`;

function fishingNicheOrHay(): string {
  return `(
    ${HAY} ~* '${GUIDE_EXPLICIT_FISHING_PG}'
    or lower(coalesce(niche, '')) ~* 'fishing_guide|guided-fishing|^fishing$'
  )`;
}

function huntingNicheOrHay(): string {
  return `(
    lower(btrim(coalesce(trade_type, ''))) = 'hunting'
    or ${HAY} ~* '${GUIDE_EXPLICIT_HUNTING_PG}'
    or lower(coalesce(niche, '')) ~* 'hunting_guide|guided-hunting|^hunting$'
  )`;
}

/** Confirmed fishing guides only (generic trade_type=guide rows excluded). */
export function sqlConfirmedFishingGuideExpr(): string {
  return `(${fishingNicheOrHay()} and not (${huntingNicheOrHay()}))`;
}

/** Confirmed hunting guides (generic trade_type=guide excluded). */
export function sqlConfirmedHuntingGuideExpr(): string {
  return `(${huntingNicheOrHay()} and not (${fishingNicheOrHay()}))`;
}

/** Generic outdoor guides: guide trade without explicit fishing/hunting copy. */
export function sqlGenericGuideFallbackExpr(): string {
  return `(
    (
      lower(btrim(coalesce(trade_type, ''))) = 'guide'
      or ${HAY} ~* 'guide[[:space:]]*service'
    )
    and not (${fishingNicheOrHay()})
    and not (${huntingNicheOrHay()})
  )`;
}