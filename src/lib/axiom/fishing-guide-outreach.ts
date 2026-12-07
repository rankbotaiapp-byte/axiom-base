/**
 * Fishing guide outreach landing (`/t/{slug}?niche=fishing_guide`).
 * Media paths mirror `niche-default-heroes.ts` (no import — avoids outreach batch cycle).
 */

import { emptyOutreachTenant, formatPhone, type OutreachTenant } from "./plumber-outreach.ts";

export { emptyOutreachTenant, formatPhone };
export type { OutreachTenant };

export const FISHING_GUIDE_GENERIC_NAME = "YOUR GUIDE SERVICE";
export const FISHING_GUIDE_UNLOCK_CTA = "$1 14-Day Trial / First Booked Trip";

export const FISHING_GUIDE_HERO_LOOP = "/media/fishing-default-hero.mp4";
export const FISHING_GUIDE_HERO_POSTER = "/media/fishing-default-hero.jpg";
export const FISHING_GUIDE_HERO_LOOP_FALLBACK = "";
export const FISHING_GUIDE_HERO_POSTER_FALLBACK = FISHING_GUIDE_HERO_POSTER;

export function isFishingGuideCampaign(value?: string | null): boolean {
  const v = (value ?? "").trim().toLowerCase();
  if (!v) return false;
  return (
    v === "fishing_guide" ||
    v === "fishing" ||
    v === "fishing_charter" ||
    v === "guided_fishing" ||
    v.includes("fishing_guide") ||
    v.includes("fishing-charter") ||
    v.includes("fishing charter") ||
    v.includes("guided fishing") ||
    v.includes("guided_fishing") ||
    v.includes("fly fish") ||
    v.includes("fly-fish") ||
    v.includes("fishing guide") ||
    v.includes("fishing-guide") ||
    v.includes("drift boat") ||
    v.includes("drift-boat") ||
    (v.includes("fishing") && (v.includes("guide") || v.includes("charter") || v.includes("drift"))) ||
    v.includes("fishing-default-hero")
  );
}

export function fishingGuideCampaignPath(slug: string, opts?: { greet?: boolean; studio?: boolean }): string {
  const safe =
    slug
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64) || "rogue-river-guides";
  const params = new URLSearchParams({ niche: "fishing_guide" });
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

export type FishingGuideHeroConfig = {
  videoSrc: string;
  poster: string;
  businessName: string;
  phone: string;
  hullBusinessLine: string;
  hullPhoneLine: string;
  hullOverlayStyle?: Record<string, string>;
  tagline: string;
  primaryCta: { label: string; href?: string };
  secondaryCta: { label: string; href: string };
  bg: string;
};

export const fishingGuideHeroDefaults: FishingGuideHeroConfig = {
  videoSrc: FISHING_GUIDE_HERO_LOOP,
  poster: FISHING_GUIDE_HERO_POSTER,
  businessName: FISHING_GUIDE_GENERIC_NAME,
  phone: "",
  hullBusinessLine: FISHING_GUIDE_GENERIC_NAME,
  hullPhoneLine: "",
  tagline: "ROGUE RIVER DRIFT · FLY & LIGHT TACKLE",
  primaryCta: { label: "CALL" },
  secondaryCta: { label: "BOOK A TRIP", href: "#book" },
  bg: "#050507",
};

export function mergeFishingGuideHero(
  tenantHero?: Partial<FishingGuideHeroConfig> | null,
  overrides?: Partial<FishingGuideHeroConfig> | null,
): FishingGuideHeroConfig {
  const merged = { ...fishingGuideHeroDefaults, ...compactDefined(tenantHero), ...compactDefined(overrides) };
  const businessName = (merged.businessName || FISHING_GUIDE_GENERIC_NAME).trim() || FISHING_GUIDE_GENERIC_NAME;
  const phone = (merged.phone || "").trim();
  return { ...merged, businessName, phone };
}

export function liveCallHref(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 10) return "";
  return `tel:${digits}`;
}