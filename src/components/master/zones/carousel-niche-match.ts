import {
  CAROUSEL_DESK_LABELS,
  type CarouselDeskNicheId,
  type CarouselDeskQueryNiche,
  leadMatchesCarouselDeskNiche,
} from "@/lib/axiom/carousel-niche-desk";

/** Tab order matches landing carousel (not lexical desk ids). */
const CAROUSEL_TAB_ORDER: CarouselDeskNicheId[] = [
  "hvac",
  "barber",
  "auto_repair",
  "tattoo",
  "plumbing",
  "electrical",
  "fishing_guide",
  "hunting_guide",
];

export type CarouselNicheTabId = CarouselDeskQueryNiche;

export const CAROUSEL_NICHE_TABS: { id: CarouselNicheTabId; label: string; carousel: CarouselDeskQueryNiche }[] = [
  ...CAROUSEL_TAB_ORDER.map((id) => ({
    id,
    label: CAROUSEL_DESK_LABELS[id],
    carousel: id,
  })),
  { id: "generic_guide", label: "Generic guides", carousel: "generic_guide" },
];

export function leadMatchesCarouselNiche(
  lead: { tradeType?: string; tradeLabel?: string; businessName?: string; niche?: string },
  nicheId: CarouselDeskQueryNiche,
): boolean {
  if (nicheId === "generic_guide") return false;
  return leadMatchesCarouselDeskNiche(lead, nicheId);
}