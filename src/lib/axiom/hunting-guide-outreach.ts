/**
 * Hunting guide outreach landing (`/t/{slug}?niche=hunting_guide`).
 * Media paths mirror `niche-default-heroes.ts` (no import — avoids outreach batch cycle).
 */

import { emptyOutreachTenant, formatPhone, type OutreachTenant } from "./plumber-outreach.ts";

export { emptyOutreachTenant, formatPhone };
export type { OutreachTenant };

export const HUNTING_GUIDE_GENERIC_NAME = "YOUR OUTFITTER";
export const HUNTING_GUIDE_UNLOCK_CTA = "$1 14-Day Trial / First Booked Hunt";

export const HUNTING_GUIDE_HERO_LOOP = "/media/hunting-guide-default.mp4";
export const HUNTING_GUIDE_HERO_POSTER = "/media/hunting-guide-default.jpg";
export const HUNTING_GUIDE_HERO_LOOP_FALLBACK = "";
export const HUNTING_GUIDE_HERO_POSTER_FALLBACK = HUNTING_GUIDE_HERO_POSTER;

export function isHuntingGuideCampaign(value?: string | null): boolean {
  const v = (value ?? "").trim().toLowerCase();
  if (!v) return false;
  if (v.includes("fishing") && !v.includes("hunting")) return false;
  return (
    v === "hunting_guide" ||
    v === "hunting" ||
    v === "hunting_outfitter" ||
    v === "guided_hunting" ||
    v === "archery_guide" ||
    v.includes("hunting_guide") ||
    v.includes("hunting-guide") ||
    v.includes("hunting guide") ||
    v.includes("hunting outfitter") ||
    v.includes("hunting-outfitter") ||
    v.includes("guided hunting") ||
    v.includes("guided_hunting") ||
    v.includes("archery guide") ||
    v.includes("archery-guide") ||
    v.includes("archery_guide") ||
    v.includes("bowhunt") ||
    v.includes("bow hunt") ||
    (v.includes("hunting") && (v.includes("guide") || v.includes("outfitter"))) ||
    v.includes("hunting-guide-default")
  );
}

export function huntingGuideCampaignPath(slug: string, opts?: { greet?: boolean; studio?: boolean }): string {
  const safe =
    slug
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64) || "rogue-valley-outfitters";
  const params = new URLSearchParams({ niche: "hunting_guide" });
  if (opts?.greet !== false) params.set("greet", "1");
  if (opts?.studio) params.set("studio", "1");
  return `/t/${safe}?${params.toString()}`;
}

export function compactDefined<T extends Record<string, unknown>>(input?: Partial<T> | null): Partial<T> {
  if (!input) return {};
  const out: Partial<T> = {};
  for (const [key, value] of Object.entries(input)) {
    if (value !== undefined) (out as Record<string, unknown>)[key] = value;
  }
  return out;
}

export type HuntingGuideHeroConfig = {
  videoSrc: string;
  poster: string;
  businessName: string;
  phone: string;
  crestBusinessLine: string;
  crestPhoneLine: string;
  crestOverlayStyle?: Record<string, string>;
  tagline: string;
  primaryCta: { label: string; href?: string };
  secondaryCta: { label: string; href: string };
  bg: string;
};

export const huntingGuideHeroDefaults: HuntingGuideHeroConfig = {
  videoSrc: HUNTING_GUIDE_HERO_LOOP,
  poster: HUNTING_GUIDE_HERO_POSTER,
  businessName: HUNTING_GUIDE_GENERIC_NAME,
  phone: "",
  crestBusinessLine: HUNTING_GUIDE_GENERIC_NAME,
  crestPhoneLine: "",
  tagline: "ROGUE VALLEY · ARCHERY & RIFLE GUIDES",
  primaryCta: { label: "CALL" },
  secondaryCta: { label: "BOOK A HUNT", href: "#book" },
  bg: "#050507",
};

export function mergeHuntingGuideHero(
  tenantHero?: Partial<HuntingGuideHeroConfig> | null,
  overrides?: Partial<HuntingGuideHeroConfig> | null,
): HuntingGuideHeroConfig {
  const merged = { ...huntingGuideHeroDefaults, ...compactDefined(tenantHero), ...compactDefined(overrides) };
  const businessName = (merged.businessName || HUNTING_GUIDE_GENERIC_NAME).trim() || HUNTING_GUIDE_GENERIC_NAME;
  const phone = (merged.phone || "").trim();
  return { ...merged, businessName, phone };
}

export function liveCallHref(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 10) return "";
  return `tel:${digits}`;
}