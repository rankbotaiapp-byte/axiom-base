import { resolveCatalogNiche, type CatalogNiche } from "@/config/catalog";
import { sheetsForNiche } from "@/config/niche-sheets";

/** Niche key for sheet tiles + defaultProof (outreach query values, slug hints, catalog ids). */
export function resolveProofGalleryNiche(
  input: string | null | undefined,
): string {
  const key = (input ?? "").trim().toLowerCase();
  if (!key) return "contractor";
  if (sheetsForNiche(key).length) return key;
  if (sheetsForNiche(key.replace(/-/g, "_")).length) return key.replace(/-/g, "_");
  if (key === "beauty_salon" || key === "hair_salon" || key === "salon") return "beauty-salon";
  if (key === "auto" || key === "auto-repair") return "auto_repair";
  return resolveCatalogNiche(key);
}

export function proofCatalogNiche(nicheKey: string): CatalogNiche {
  return resolveCatalogNiche(nicheKey);
}