import type { TenantStorefrontConfig } from "@/lib/schemas/tenant";
import { nicheDefaultHeroConfig } from "./niche-default-heroes";
import { isPlumbingCampaign } from "./plumber-outreach";
import { isElectricalCampaign } from "./electrician-outreach";
import { isHvacCampaign } from "./hvac-outreach";
import { isAutoRepairCampaign } from "./auto-repair-outreach";
import { isFishingGuideCampaign } from "./fishing-guide-outreach";
import { isHuntingGuideCampaign } from "./hunting-guide-outreach";
import { isBarberCampaign } from "./barber-outreach";
import { isTattooCampaign } from "./tattoo-outreach";
import { isBeautySalonCampaign } from "./beauty-salon-outreach";

/** Poster URL for LCP — tenant hero, proof slot, or niche default still. */
export function resolveStorefrontHeroPoster(
  config: TenantStorefrontConfig,
  ownerHeroUrl?: string | null,
): string {
  if (ownerHeroUrl?.trim()) return ownerHeroUrl.trim();
  const poster = config.hero.media.posterUrl?.trim();
  if (poster) return poster;
  const slug = config.slug;
  const niches = [
    ["plumbing", isPlumbingCampaign],
    ["electrical", isElectricalCampaign],
    ["hvac", isHvacCampaign],
    ["auto_repair", isAutoRepairCampaign],
    ["fishing_guide", isFishingGuideCampaign],
    ["hunting_guide", isHuntingGuideCampaign],
    ["barber", isBarberCampaign],
    ["tattoo", isTattooCampaign],
    ["beauty_salon", isBeautySalonCampaign],
  ] as const;
  for (const [key, probe] of niches) {
    if (probe(slug) || probe(config.hero.media.alt) || probe(config.hero.media.videoUrl)) {
      return nicheDefaultHeroConfig(key).posterUrl || "/media/plumbing-default-hero.jpg";
    }
  }
  return "/media/plumbing-default-hero.jpg";
}