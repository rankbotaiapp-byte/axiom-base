/**
 * Plumber pre-send enrichment: pure rules for picking a usable business photo and
 * choosing the custom vs default hero the outreach card shows. No I/O (node:test).
 */

export const ENRICHMENT_STATUSES = ["pending", "enriched", "fallback", "failed"] as const;
export type EnrichmentStatus = (typeof ENRICHMENT_STATUSES)[number];

export const HERO_MODES = ["custom", "default"] as const;
export type HeroMode = (typeof HERO_MODES)[number];

export const ENRICH_BATCH_DEFAULT = 20;
export const ENRICH_BATCH_MAX = 50;
/** Photos checked per lead before falling back, so one lead cannot eat the run budget. */
export const ENRICH_MAX_CANDIDATES = 8;

/** Default `axio-plumber-hero` visual for leads without a usable photo. */
export const DEFAULT_PLUMBER_HERO_STILL = "/media/axio-plumber-hero.jpg";
export const DEFAULT_PLUMBER_HERO_ANIM = "/media/axio-plumber-hero.mp4";

/**
 * Calibrated with sharp on our own media (greyscale, resized to 800px wide): real
 * truck/jobsite photos score entropy >= 7.0 and sharpness >= 0.53; a sigma-2 blur
 * drops sharpness to 0.31; flat logos score entropy ~0.65 and gradient banners ~6.3.
 */
export const PHOTO_QUALITY = {
  minWidth: 800,
  minHeight: 450,
  minAspect: 1.1,
  maxAspect: 2.6,
  minEntropy: 6.6,
  minSharpness: 0.4,
  minBytes: 15_000,
  maxBytes: 12 * 1024 * 1024,
} as const;

export const PHOTO_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

export type PhotoMetrics = {
  width: number;
  height: number;
  bytes: number;
  mime: string;
  /** Greyscale entropy at 800px wide. */
  entropy: number;
  /** sharp `stats().sharpness` at 800px wide. */
  sharpness: number;
  /** False when the image has visible transparency (logos, cut-outs). */
  opaque: boolean;
};

export type PhotoVerdict = { ok: true } | { ok: false; reason: string };

export function assessPhotoQuality(m: PhotoMetrics): PhotoVerdict {
  const q = PHOTO_QUALITY;
  if (!(PHOTO_MIME_TYPES as readonly string[]).includes(m.mime)) return { ok: false, reason: `unsupported type ${m.mime || "unknown"}` };
  if (m.bytes < q.minBytes) return { ok: false, reason: "file too small" };
  if (m.bytes > q.maxBytes) return { ok: false, reason: "file over 12 MB" };
  if (m.width < q.minWidth || m.height < q.minHeight) return { ok: false, reason: `too small (${m.width}x${m.height})` };
  const aspect = m.width / m.height;
  if (aspect < q.minAspect || aspect > q.maxAspect) return { ok: false, reason: `not landscape (${aspect.toFixed(2)})` };
  if (!m.opaque) return { ok: false, reason: "transparent image (logo)" };
  if (m.entropy < q.minEntropy) return { ok: false, reason: `flat graphic (entropy ${m.entropy.toFixed(2)})` };
  if (m.sharpness < q.minSharpness) return { ok: false, reason: `blurry (sharpness ${m.sharpness.toFixed(2)})` };
  return { ok: true };
}

export function parseEnrichLimit(raw: unknown): number {
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n) || n <= 0) return ENRICH_BATCH_DEFAULT;
  return Math.min(ENRICH_BATCH_MAX, n);
}

/** Optional canary scope: a single `lead_slug`, or empty to take the next pending batch. */
export function parseEnrichSlug(raw: unknown): string {
  return String(raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\/[^/]+/i, "")
    .replace(/^\/+/, "")
    .replace(/^t\//, "")
    .split(/[/?#]/)[0]
    .replace(/[^a-z0-9-]/g, "")
    .slice(0, 120);
}

export function isPlumbingLead(niche: string | null | undefined, tradeType?: string | null): boolean {
  return /plumb/i.test(`${niche ?? ""} ${tradeType ?? ""}`);
}

/** Dataset images first (already tied to the lead), then website images; https only, deduped. */
export function orderPhotoCandidates(input: { dataset: string[]; website: string[] }, max = ENRICH_MAX_CANDIDATES): string[] {
  const out: string[] = [];
  for (const url of [...input.dataset, ...input.website]) {
    const value = url.trim();
    if (!/^https:\/\//i.test(value) || out.includes(value)) continue;
    out.push(value);
    if (out.length >= max) break;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Google Places
// ---------------------------------------------------------------------------

export type PlacesPhoto = { name: string; widthPx?: number; heightPx?: number };

/** Large landscape Places photos, biggest first. */
export function rankPlacesPhotos(photos: readonly PlacesPhoto[] | null | undefined, max = 3): PlacesPhoto[] {
  return (photos ?? [])
    .filter((p) => {
      const w = Number(p.widthPx ?? 0);
      const h = Number(p.heightPx ?? 0);
      return Boolean(p.name) && w >= PHOTO_QUALITY.minWidth && h >= PHOTO_QUALITY.minHeight && w / h >= PHOTO_QUALITY.minAspect;
    })
    .sort((a, b) => Number(b.widthPx ?? 0) * Number(b.heightPx ?? 0) - Number(a.widthPx ?? 0) * Number(a.heightPx ?? 0))
    .slice(0, max);
}

const NAME_NOISE = new Set([
  "plumbing", "plumber", "plumbers", "llc", "inc", "co", "corp", "company", "services", "service",
  "and", "the", "of", "heating", "cooling", "drain", "drains", "sewer", "rooter", "pros", "pro",
]);

function nameTokens(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/&/g, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 1 && !NAME_NOISE.has(t));
}

/**
 * Text Search returns the closest place, which may be a competitor. Only accept it
 * when at least half of the lead's distinctive name words appear in the place name.
 */
export function placeNameMatches(businessName: string, placeName: string): boolean {
  const mine = nameTokens(businessName);
  if (!mine.length) return false;
  const theirs = new Set(nameTokens(placeName));
  const shared = mine.filter((t) => theirs.has(t)).length;
  return shared >= 1 && shared / mine.length >= 0.5;
}

// ---------------------------------------------------------------------------
// Outreach card hero
// ---------------------------------------------------------------------------

/** Absolute https still for the email card: upgraded hero for `custom`, else the default plumber hero. */
export function plumberEmailHeroUrl(input: { heroMode: string | null | undefined; upgradedHeroUrl: string | null | undefined; origin: string }): {
  mode: HeroMode;
  url: string;
} {
  const upgraded = (input.upgradedHeroUrl ?? "").trim();
  if (input.heroMode === "custom" && /^https:\/\//i.test(upgraded)) return { mode: "custom", url: upgraded };
  const origin = input.origin.trim().replace(/\/$/, "");
  return { mode: "default", url: /^https:\/\//i.test(origin) ? `${origin}${DEFAULT_PLUMBER_HERO_STILL}` : "" };
}
