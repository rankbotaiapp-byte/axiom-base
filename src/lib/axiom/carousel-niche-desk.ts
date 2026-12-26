/**
 * Eight landing-carousel niches — shared SQL regex + client matching for /master desk.
 */

import { classifyGuideServiceBucket, type GuideLeadFields } from "./guide-service-classify";

export const CAROUSEL_DESK_NICHE_IDS = [
  "hvac",
  "barber",
  "auto_repair",
  "tattoo",
  "plumbing",
  "electrical",
  "fishing_guide",
  "hunting_guide",
] as const;

export type CarouselDeskNicheId = (typeof CAROUSEL_DESK_NICHE_IDS)[number];

/** Zone 4 puller tab id (8 carousel niches + generic outdoor guides). */
export type CarouselDeskQueryNiche = CarouselDeskNicheId | "generic_guide";

export const CAROUSEL_DESK_LABELS: Record<CarouselDeskNicheId, string> = {
  hvac: "HVAC",
  barber: "Barber",
  auto_repair: "Auto Repair",
  tattoo: "Tattoo",
  plumbing: "Plumbing",
  electrical: "Electrical",
  fishing_guide: "Fishing Guide",
  hunting_guide: "Hunting Guide",
};

export type { GuideLeadFields, GuideServiceBucket } from "./guide-service-classify";
export {
  classifyGuideServiceBucket,
  isGenericGuideLead,
  leadHasExplicitFishingTerms,
  leadHasExplicitHuntingTerms,
  leadLooksLikeGuideService,
} from "./guide-service-classify";

/** Postgres `~*` regex on the desk haystack (trade_type, trade_label, business_name, niche). */
export function carouselDeskNicheSqlRegex(niche: CarouselDeskNicheId): string {
  switch (niche) {
    case "plumbing":
      return "plumb|drain|sewer|septic";
    case "electrical":
      return "electric";
    case "hvac":
      return "hvac|heat|furnace|air[[:space:]]*cond|a/?c";
    case "barber":
      return "barber|barbershop";
    case "auto_repair":
      return "auto|mechanic|collision|automotive";
    case "tattoo":
      return "tattoo";
    case "fishing_guide":
      return "fishing|charter|angler";
    case "hunting_guide":
      return "hunting|outfitter|elk|deer";
    default:
      return ".*";
  }
}

export function leadHaystack(lead: GuideLeadFields): string {
  return `${lead.tradeType ?? ""} ${lead.tradeLabel ?? ""} ${lead.businessName ?? ""} ${lead.niche ?? ""}`
    .toLowerCase()
    .replace(/\s+/g, " ");
}

export function leadMatchesCarouselDeskNiche(lead: GuideLeadFields, nicheId: CarouselDeskNicheId): boolean {
  if (nicheId === "fishing_guide") {
    return classifyGuideServiceBucket(lead) === "fishing";
  }
  if (nicheId === "hunting_guide") {
    return classifyGuideServiceBucket(lead) === "hunting";
  }

  const hay = leadHaystack(lead);
  const rx = new RegExp(carouselDeskNicheSqlRegex(nicheId).replace(/\[\[:space:\]\]/g, " "), "i");
  return rx.test(hay);
}

export function parseCarouselDeskNiche(raw: string | null | undefined): CarouselDeskNicheId | null {
  const key = String(raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/-/g, "_");
  return (CAROUSEL_DESK_NICHE_IDS as readonly string[]).includes(key) ? (key as CarouselDeskNicheId) : null;
}

export function parseCarouselDeskQueryNiche(raw: string | null | undefined): CarouselDeskQueryNiche | null {
  const key = String(raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/-/g, "_");
  if (key === "generic_guide" || key === "generic_guides") return "generic_guide";
  return parseCarouselDeskNiche(key);
}

export const CAROUSEL_DESK_HAYSTACK_SQL =
  "lower(coalesce(trade_type,'') || ' ' || coalesce(trade_label,'') || ' ' || coalesce(business_name,'') || ' ' || coalesce(niche,''))";