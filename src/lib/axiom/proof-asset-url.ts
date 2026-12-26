/** Allow owner proof stills through /master preview without treating them as niche sheet tiles. */

const STORAGE_PUBLIC = /^https:\/\/[a-z0-9.-]+\/storage\/v1\/object\/public\/[a-z0-9._/-]+\.(webp|png|jpe?g)(\?.*)?$/i;
const SHOP_MEDIA = /^\/api\/shop-media\/med_[a-zA-Z0-9]+(?:\?.*)?$/;
const LAYOUT_STILL = /^\/layout\/[a-z0-9._/-]+\.(webp|png|jpe?g)(?:\?.*)?$/i;

export function isOwnerProofAsset(asset: string | null | undefined): boolean {
  const value = (asset ?? "").trim();
  if (!value) return false;
  if (SHOP_MEDIA.test(value) || LAYOUT_STILL.test(value)) return true;
  if (STORAGE_PUBLIC.test(value)) return true;
  if (/^https:\/\//i.test(value) && /\/storage\/v1\/object\/public\//i.test(value) && /\.(webp|png|jpe?g)(\?|$)/i.test(value)) {
    return true;
  }
  return false;
}

export function masterProofImageUrl(asset: string | null, origin: string): string {
  if (!asset) return "";
  const value = asset.trim();
  if (/^med_[a-zA-Z0-9]+$/.test(value)) return `/api/shop-media/${value}`;
  if (isOwnerProofAsset(value)) {
    if (value.startsWith("/")) return value.split("?")[0] ?? value;
    return value;
  }
  try {
    const url = new URL(value, origin);
    if (url.origin !== origin) return "";
    if (!/^\/(?:media|layout|api\/shop-media)\/.+/i.test(url.pathname)) return "";
    if (url.pathname.startsWith("/api/shop-media/")) return url.pathname;
    if (!/\.(webp|png|jpe?g)$/i.test(url.pathname)) return "";
    return url.pathname;
  } catch {
    return "";
  }
}
