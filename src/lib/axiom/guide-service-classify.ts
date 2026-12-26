/**
 * Three-way guide classification: confirmed fishing, confirmed hunting, generic outdoor guide.
 * Shared by carousel desk matchers, hero resolution, and SQL fragments (via guide-service-classify.server).
 */

export type GuideServiceBucket = "fishing" | "hunting" | "generic_guide";

export type GuideLeadFields = {
  tradeType?: string | null;
  tradeLabel?: string | null;
  businessName?: string | null;
  niche?: string | null;
  description?: string | null;
  services?: string | null;
};

/** Postgres `~*` fragment (case-insensitive). */
export const GUIDE_EXPLICIT_FISHING_PG =
  "fishing|charter|angler|fly[[:space:]]*fish|salmon|steelhead|trout|bass|drift[[:space:]]*boat|sport[[:space:]]*fish";

export const GUIDE_EXPLICIT_HUNTING_PG =
  "hunting|hunt|outfitter|elk|deer|waterfowl|big[[:space:]]*game|archery";

export const EXPLICIT_FISHING_RE =
  /fishing|charter|angler|fly\s*fish|salmon|steelhead|trout|bass|drift\s*boat|sport\s*fish/i;

export const EXPLICIT_HUNTING_RE =
  /hunting|hunt|outfitter|elk|deer|waterfowl|big\s*game|archery/i;

const FISHING_NICHE_RE = /fishing_guide|guided.fishing|^fishing$/i;
const HUNTING_NICHE_RE = /hunting_guide|guided.hunting|^hunting$/i;

export function guideLeadHaystack(lead: GuideLeadFields): string {
  return [
    lead.tradeType ?? "",
    lead.tradeLabel ?? "",
    lead.businessName ?? "",
    lead.niche ?? "",
    lead.description ?? "",
    lead.services ?? "",
  ]
    .join(" ")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function leadHasExplicitFishingTerms(lead: GuideLeadFields): boolean {
  const hay = guideLeadHaystack(lead);
  const niche = String(lead.niche ?? "").trim();
  if (EXPLICIT_FISHING_RE.test(hay)) return true;
  return FISHING_NICHE_RE.test(niche);
}

export function leadHasExplicitHuntingTerms(lead: GuideLeadFields): boolean {
  const hay = guideLeadHaystack(lead);
  const niche = String(lead.niche ?? "").trim();
  const trade = String(lead.tradeType ?? "")
    .trim()
    .toLowerCase();
  if (trade === "hunting") return true;
  if (EXPLICIT_HUNTING_RE.test(hay)) return true;
  return HUNTING_NICHE_RE.test(niche);
}

export function leadLooksLikeGuideService(lead: GuideLeadFields): boolean {
  const trade = String(lead.tradeType ?? "")
    .trim()
    .toLowerCase();
  const label = String(lead.tradeLabel ?? "").toLowerCase();
  const hay = guideLeadHaystack(lead);
  if (trade === "guide") return true;
  if (/\bguide\b/.test(label) || /guide service/.test(hay)) return true;
  return false;
}

/** Classify guide-like leads; returns null when the row is not a guide service. */
export function classifyGuideServiceBucket(lead: GuideLeadFields): GuideServiceBucket | null {
  if (leadHasExplicitFishingTerms(lead) && !leadHasExplicitHuntingTerms(lead)) return "fishing";
  if (leadHasExplicitFishingTerms(lead) && leadHasExplicitHuntingTerms(lead)) return "fishing";
  if (leadHasExplicitHuntingTerms(lead)) return "hunting";
  if (leadLooksLikeGuideService(lead)) return "generic_guide";
  return null;
}

export function isGenericGuideLead(lead: GuideLeadFields): boolean {
  return classifyGuideServiceBucket(lead) === "generic_guide";
}