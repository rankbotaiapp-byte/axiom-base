import "server-only";
import type { CarouselDeskNicheId, CarouselDeskQueryNiche } from "./carousel-niche-desk";
import { CAROUSEL_DESK_NICHE_IDS } from "./carousel-niche-desk";
import {
  sqlConfirmedFishingGuideExpr,
  sqlConfirmedHuntingGuideExpr,
  sqlGenericGuideFallbackExpr,
} from "./guide-service-classify.server";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

const HAY = `lower(coalesce(trade_type,'') || ' ' || coalesce(trade_label,'') || ' ' || coalesce(business_name,'') || ' ' || coalesce(niche,''))`;

/** GIN-trgm friendly (LIKE '%term%'); keep fishing/hunting on regex — do not change guide logic. */
function hayLikeTerms(terms: readonly string[]): string {
  const esc = (t: string) => t.replace(/'/g, "''");
  return terms.map((term) => `(${HAY} like '%${esc(term)}%')`).join(" or ");
}

/** Raw SQL boolean expression (claimed filter applied separately). */
export function carouselDeskNicheSqlExpr(niche: CarouselDeskQueryNiche): string {
  switch (niche) {
    case "plumbing":
      return `(${hayLikeTerms(["plumb", "drain", "sewer", "septic"])})`;
    case "electrical":
      return `(${HAY} like '%electric%')`;
    case "hvac":
      return `(${hayLikeTerms(["hvac", "heat", "furnace", "air cond", "a/c"])})`;
    case "barber":
      return `(${hayLikeTerms(["barber", "barbershop"])})`;
    case "auto_repair":
      return `(${hayLikeTerms(["auto", "mechanic", "collision", "automotive"])})`;
    case "tattoo":
      return `(${HAY} like '%tattoo%')`;
    case "fishing_guide":
      return sqlConfirmedFishingGuideExpr();
    case "hunting_guide":
      return sqlConfirmedHuntingGuideExpr();
    case "generic_guide":
      return sqlGenericGuideFallbackExpr();
    default:
      return "false";
  }
}

export function carouselDeskCountSelectColumns(): string {
  const nicheCols = CAROUSEL_DESK_NICHE_IDS.map(
    (id) => `count(*) filter (where claimed = false and ${carouselDeskNicheSqlExpr(id)})::int as ${id}`,
  ).join(",\n        ");
  return `${nicheCols},
        count(*) filter (where claimed = false and ${sqlGenericGuideFallbackExpr()})::int as generic_guide_fallback`;
}

export type CarouselNicheCountRow = Record<CarouselDeskNicheId, number>;

export function rowToCarouselCounts(row: Record<string, unknown>): CarouselNicheCountRow & {
  genericGuideFallback: number;
} {
  const out = {} as CarouselNicheCountRow & { genericGuideFallback: number };
  for (const id of CAROUSEL_DESK_NICHE_IDS) {
    out[id] = Number(row[id] ?? 0) || 0;
  }
  out.genericGuideFallback = Number(row.generic_guide_fallback ?? 0) || 0;
  return out;
}

export function parseCarouselDeskCursor(raw: string | null | undefined): { primeScore: number; id: string } | null {
  const text = String(raw ?? "").trim();
  if (!text) return null;
  const parts = text.split(":");
  if (parts.length !== 2) return null;
  const primeScore = Number(parts[0]);
  const id = parts[1]?.trim() ?? "";
  if (!id || !Number.isFinite(primeScore)) return null;
  return { primeScore, id };
}

export function encodeCarouselDeskCursor(primeScore: number, id: string): string {
  return `${Math.floor(primeScore)}:${id}`;
}

export function carouselDeskKeysetSql(cursor: { primeScore: number; id: string } | null): string {
  if (!cursor) return "true";
  const ps = Math.floor(cursor.primeScore);
  const id = cursor.id.replace(/'/g, "''");
  return `(coalesce(prime_score, 0) < ${ps} or (coalesce(prime_score, 0) = ${ps} and id::text > '${id}'))`;
}

export function carouselDeskNichePredicate(sql: Sql, niche: CarouselDeskQueryNiche) {
  const hay = sql`lower(coalesce(trade_type,'') || ' ' || coalesce(trade_label,'') || ' ' || coalesce(business_name,'') || ' ' || coalesce(niche,''))`;
  switch (niche) {
    case "plumbing":
      return sql`(
        ${hay} like '%plumb%' or ${hay} like '%drain%' or ${hay} like '%sewer%' or ${hay} like '%septic%'
      )`;
    case "electrical":
      return sql`(${hay} like '%electric%')`;
    case "hvac":
      return sql`(
        ${hay} like '%hvac%' or ${hay} like '%heat%' or ${hay} like '%furnace%' or ${hay} like '%air cond%' or ${hay} like '%a/c%'
      )`;
    case "barber":
      return sql`(${hay} like '%barber%' or ${hay} like '%barbershop%')`;
    case "auto_repair":
      return sql`(
        ${hay} like '%auto%' or ${hay} like '%mechanic%' or ${hay} like '%collision%' or ${hay} like '%automotive%'
      )`;
    case "tattoo":
      return sql`(${hay} like '%tattoo%')`;
    case "fishing_guide":
      return sql`(
        (
          ${hay} ~* 'fishing|charter|angler|fly[[:space:]]*fish|salmon|steelhead|trout|bass|drift[[:space:]]*boat|sport[[:space:]]*fish'
          or lower(coalesce(niche, '')) ~* 'fishing_guide|guided-fishing|^fishing$'
        )
        and not (
          lower(btrim(coalesce(trade_type, ''))) = 'hunting'
          or ${hay} ~* 'hunting|hunt|outfitter|elk|deer|waterfowl|big[[:space:]]*game|archery'
          or lower(coalesce(niche, '')) ~* 'hunting_guide|guided-hunting|^hunting$'
        )
      )`;
    case "hunting_guide":
      return sql`(
        (
          lower(btrim(coalesce(trade_type, ''))) = 'hunting'
          or ${hay} ~* 'hunting|hunt|outfitter|elk|deer|waterfowl|big[[:space:]]*game|archery'
          or lower(coalesce(niche, '')) ~* 'hunting_guide|guided-hunting|^hunting$'
        )
        and not (
          ${hay} ~* 'fishing|charter|angler|fly[[:space:]]*fish|salmon|steelhead|trout|bass|drift[[:space:]]*boat|sport[[:space:]]*fish'
          or lower(coalesce(niche, '')) ~* 'fishing_guide|guided-fishing|^fishing$'
        )
      )`;
    case "generic_guide":
      return sql`(
        (
          lower(btrim(coalesce(trade_type, ''))) = 'guide'
          or ${hay} ~* 'guide[[:space:]]*service'
        )
        and not (
          ${hay} ~* 'fishing|charter|angler|fly[[:space:]]*fish|salmon|steelhead|trout|bass|drift[[:space:]]*boat|sport[[:space:]]*fish'
          or lower(coalesce(niche, '')) ~* 'fishing_guide|guided-fishing|^fishing$'
        )
        and not (
          lower(btrim(coalesce(trade_type, ''))) = 'hunting'
          or ${hay} ~* 'hunting|hunt|outfitter|elk|deer|waterfowl|big[[:space:]]*game|archery'
          or lower(coalesce(niche, '')) ~* 'hunting_guide|guided-hunting|^hunting$'
        )
      )`;
    default:
      return sql`false`;
  }
}

export { sqlGenericGuideFallbackExpr } from "./guide-service-classify.server";