import "server-only";
import { readLandingLead } from "./business-lookup.server";
import { hydrateLeadStorefront } from "./hydrate-storefront";
import { nicheDefaultHeroConfig } from "./niche-default-heroes";
import type { TenantStorefrontConfig } from "@/lib/schemas/tenant";

/** Hydrate a draft `/t/[slug]` storefront from `preloaded_leads` when no on-disk config exists. */
export async function loadPreloadedLeadStorefront(slug: string): Promise<TenantStorefrontConfig | null> {
  const lead = await readLandingLead({ slug });
  if (!lead?.slug) return null;
  const niche = lead.trade || "plumbing";
  const defaults = nicheDefaultHeroConfig(niche, "");
  const config = hydrateLeadStorefront({
    slug: lead.slug,
    businessName: lead.businessName,
    niche,
    phone: lead.phone,
    email: lead.email,
    city: lead.city,
    leadId: lead.id,
    licenseVerified: lead.licenseVerified,
  });
  const hero = lead.hero;
  if (!hero) return config;
  const videoUrl = (hero.videoUrl || defaults.videoUrl).trim();
  const posterUrl = (hero.stillUrl || defaults.posterUrl).trim();
  if (!videoUrl && !posterUrl) return config;
  return {
    ...config,
    hero: {
      ...config.hero,
      media: {
        ...config.hero.media,
        kind: videoUrl ? "loop-video" : "image",
        videoUrl: videoUrl || undefined,
        posterUrl: posterUrl || config.hero.media.posterUrl,
      },
    },
  };
}