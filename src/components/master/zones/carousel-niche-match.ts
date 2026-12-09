/** Client-only carousel niche filters (landing `/` demos). No server changes. */

export const CAROUSEL_NICHE_TABS = [
  { id: "hvac", label: "HVAC", apiNiche: "hvac" as const },
  { id: "barber", label: "Barber", apiNiche: "all" as const },
  { id: "auto_repair", label: "Auto Repair", apiNiche: "all" as const },
  { id: "tattoo", label: "Tattoo", apiNiche: "all" as const },
  { id: "plumbing", label: "Plumbing", apiNiche: "plumbing" as const },
  { id: "electrical", label: "Electrical", apiNiche: "electrical" as const },
  { id: "fishing_guide", label: "Fishing Guide", apiNiche: "all" as const },
  { id: "hunting_guide", label: "Hunting Guide", apiNiche: "all" as const },
] as const;

export type CarouselNicheTabId = (typeof CAROUSEL_NICHE_TABS)[number]["id"];

export function leadMatchesCarouselNiche(
  lead: { tradeType?: string; tradeLabel?: string; businessName?: string },
  nicheId: CarouselNicheTabId,
): boolean {
  const hay = `${lead.tradeType ?? ""} ${lead.tradeLabel ?? ""} ${lead.businessName ?? ""}`.toLowerCase();
  switch (nicheId) {
    case "plumbing":
      return /plumb|drain|sewer|septic/.test(hay);
    case "electrical":
      return /electric/.test(hay);
    case "hvac":
      return /hvac|heat|furnace|air cond|a\/c/.test(hay);
    case "barber":
      return /barber|barbershop/.test(hay);
    case "auto_repair":
      return /auto|mechanic|collision|automotive/.test(hay);
    case "tattoo":
      return /tattoo/.test(hay);
    case "fishing_guide":
      return /fishing|charter/.test(hay);
    case "hunting_guide":
      return /hunting|outfitter/.test(hay);
    default:
      return false;
  }
}