/**
 * Eight live outreach niches — shared by `audit-human-ux.ts` and static checks.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { landingPreviewPath } from "../src/lib/axiom/landing-preview.ts";
import { nicheDefaultHeroConfig } from "../src/lib/axiom/niche-default-heroes.ts";
import { hydrateLeadStorefront } from "../src/lib/axiom/hydrate-storefront.ts";
import { tenantPreviewUrl } from "../src/lib/axiom/preview-link.ts";

export type UxAuditNiche = {
  id: string;
  tradeParams: string[];
  businessName: string;
  storefrontSlug: string;
  nicheQuery: string;
  /** Substrings that must not appear in non-plumbing outreach hero/copy. */
  avoidWhenNotPlumbing: string[];
};

export const UX_AUDIT_NICHES: UxAuditNiche[] = [
  {
    id: "plumbing",
    tradeParams: ["plumbing", "plumber"],
    businessName: "Audit Plumbing Co",
    storefrontSlug: "stedfast-plumbing-drain",
    nicheQuery: "plumbing",
    avoidWhenNotPlumbing: [],
  },
  {
    id: "electrical",
    tradeParams: ["electrical", "electrician"],
    businessName: "Audit Electric Co",
    storefrontSlug: "grants-pass-electric",
    nicheQuery: "electrical",
    avoidWhenNotPlumbing: ["emergency plumbing call", "plumbing storefront"],
  },
  {
    id: "hvac",
    tradeParams: ["hvac", "heating"],
    businessName: "Audit HVAC Co",
    storefrontSlug: "axiom-audit-hvac",
    nicheQuery: "hvac",
    avoidWhenNotPlumbing: ["emergency plumbing call", "plumbing storefront"],
  },
  {
    id: "barber",
    tradeParams: ["barber", "barbershop"],
    businessName: "Audit Barber Co",
    storefrontSlug: "axiom-audit-barber",
    nicheQuery: "barber",
    avoidWhenNotPlumbing: ["emergency plumbing call", "plumbing storefront"],
  },
  {
    id: "tattoo",
    tradeParams: ["tattoo"],
    businessName: "Audit Tattoo Co",
    storefrontSlug: "axiom-audit-tattoo",
    nicheQuery: "tattoo",
    avoidWhenNotPlumbing: ["emergency plumbing call", "plumbing storefront"],
  },
  {
    id: "auto_repair",
    tradeParams: ["auto_repair", "auto-repair", "auto"],
    businessName: "Audit Auto Co",
    storefrontSlug: "axiom-audit-auto-repair",
    nicheQuery: "auto_repair",
    avoidWhenNotPlumbing: ["emergency plumbing call", "plumbing storefront"],
  },
  {
    id: "fishing_guide",
    tradeParams: ["fishing_guide", "fishing-guide", "fishing"],
    businessName: "Audit Fishing Guides",
    storefrontSlug: "axiom-audit-fishing-guide",
    nicheQuery: "fishing_guide",
    avoidWhenNotPlumbing: ["emergency plumbing call", "plumbing storefront"],
  },
  {
    id: "hunting_guide",
    tradeParams: ["hunting_guide", "hunting-guide", "hunting"],
    businessName: "Audit Hunting Outfitters",
    storefrontSlug: "axiom-audit-hunting-guide",
    nicheQuery: "hunting_guide",
    avoidWhenNotPlumbing: ["emergency plumbing call", "plumbing storefront"],
  },
];

const SAMPLE_LEAD = {
  leadId: "lead_audit_sample",
  leadSlug: "audit-demo-slug",
  phone: "(541) 555-0192",
  city: "Medford",
  email: "audit@example.com",
  county: "Jackson",
};

export function outreachPreviewPathForNiche(niche: UxAuditNiche): string {
  const trade = niche.tradeParams[0] ?? niche.id;
  return landingPreviewPath({
    ...SAMPLE_LEAD,
    businessName: niche.businessName,
    leadSlug: niche.storefrontSlug,
    trade,
  });
}

export function outreachFullUrl(origin: string, niche: UxAuditNiche): string {
  const trade = niche.tradeParams[0] ?? niche.id;
  return (
    tenantPreviewUrl(origin, {
      businessName: niche.businessName,
      tradeType: trade,
      leadSlug: niche.storefrontSlug,
      leadId: SAMPLE_LEAD.leadId,
      phone: SAMPLE_LEAD.phone,
      city: SAMPLE_LEAD.city,
      county: SAMPLE_LEAD.county,
      greet: true,
    }) ?? new URL(outreachPreviewPathForNiche(niche), `${origin}/`).toString()
  );
}

export function storefrontPathForNiche(niche: UxAuditNiche): string {
  const params = new URLSearchParams({
    niche: niche.nicheQuery,
    greet: "1",
    biz: niche.businessName,
    city: SAMPLE_LEAD.city,
    phone: SAMPLE_LEAD.phone,
  });
  return `/t/${niche.storefrontSlug}?${params.toString()}`;
}

export function organicHomePathForNiche(niche: UxAuditNiche): string {
  const trade = niche.tradeParams[0] ?? niche.id;
  const params = new URLSearchParams({
    b: niche.businessName,
    phone: SAMPLE_LEAD.phone,
    city: SAMPLE_LEAD.city,
    trade,
  });
  return `/?${params.toString()}`;
}

export function mediaAssetsForNiche(niche: UxAuditNiche): { posterUrl: string; videoUrl: string } {
  const cfg = nicheDefaultHeroConfig(niche.id, niche.businessName);
  return { posterUrl: cfg.posterUrl, videoUrl: cfg.videoUrl };
}

export function ensureStorefrontSeed(root: string, niche: UxAuditNiche): void {
  const file = join(root, "data", "storefronts", `${niche.storefrontSlug}.json`);
  if (existsSync(file)) return;
  const config = hydrateLeadStorefront({
    slug: niche.storefrontSlug,
    businessName: niche.businessName,
    niche: niche.id,
    city: SAMPLE_LEAD.city,
    phone: SAMPLE_LEAD.phone,
    email: SAMPLE_LEAD.email,
    leadId: SAMPLE_LEAD.leadId,
  });
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`, "utf8");
}

export function ensureAllStorefrontSeeds(root: string): void {
  for (const niche of UX_AUDIT_NICHES) ensureStorefrontSeed(root, niche);
}