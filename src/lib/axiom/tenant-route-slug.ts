import { cleanShopSlug } from "@/lib/axiom/hydrate-storefront";

function safeDecode(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/** Route param is a Next.js placeholder or encoded bracket artifact — not a real tenant slug. */
export function isPlaceholderTenantRouteParam(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  const decoded = safeDecode(trimmed);
  if (/[\[\]]/.test(trimmed) || /[\[\]]/.test(decoded)) return true;
  if (/%5[bBdD]/i.test(trimmed)) return true;
  const lower = decoded.toLowerCase();
  if (lower === "[slug]" || lower === "slug" || lower === "%5bslug%5d") return true;
  return false;
}

/** Normalized slug for `/t/[slug]/*`, or `null` when the param must not resolve to a desk. */
export function cleanTenantRouteSlug(raw: string): string | null {
  if (isPlaceholderTenantRouteParam(raw)) return null;
  const key = cleanShopSlug(safeDecode(raw));
  if (!key || key === "slug") return null;
  return key;
}