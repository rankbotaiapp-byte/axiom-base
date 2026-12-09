/**
 * Beauty salon outreach landing (`/t/{slug}?niche=beauty_salon`).
 * Media paths mirror `niche-default-heroes.ts` (no import — avoids outreach batch cycle).
 */

import { emptyOutreachTenant, formatPhone, type OutreachTenant } from "./plumber-outreach.ts";

export { emptyOutreachTenant, formatPhone };
export type { OutreachTenant };

export const BEAUTY_SALON_GENERIC_NAME = "YOUR BEAUTY SALON";
export const BEAUTY_SALON_UNLOCK_CTA = "$1 14-Day Trial / First Booked Appointment";

export const BEAUTY_SALON_HERO_LOOP = "/media/beauty-salon-default-hero.mp4";
export const BEAUTY_SALON_HERO_POSTER = "/media/beauty-salon-default-hero-image.png";
export const BEAUTY_SALON_HERO_LOOP_FALLBACK = "";
export const BEAUTY_SALON_HERO_POSTER_FALLBACK = BEAUTY_SALON_HERO_POSTER;

export function isBeautySalonCampaign(value?: string | null): boolean {
  const v = (value ?? "").trim().toLowerCase();
  if (!v) return false;
  return (
    v === "beauty_salon" ||
    v === "beauty-salon" ||
    v === "beauty salon" ||
    v === "hair_salon" ||
    v === "hair-salon" ||
    v.includes("beauty salon") ||
    v.includes("beauty-salon") ||
    v.includes("beauty_salon") ||
    v.includes("salon-default") ||
    v.includes("luxe studio") ||
    (v.includes("salon") && !v.includes("tattoo") && !v.includes("barber"))
  );
}

export function beautySalonCampaignPath(slug: string, opts?: { greet?: boolean; studio?: boolean }): string {
  const safe =
    slug
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64) || "luxe-studio-salon";
  const params = new URLSearchParams({ niche: "beauty_salon" });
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

export type BeautySalonHeroConfig = {
  videoSrc: string;
  poster: string;
  businessName: string;
  phone: string;
  tagline: string;
  primaryCta: { label: string; href?: string };
  secondaryCta: { label: string; href: string };
  bg: string;
};

export const beautySalonHeroDefaults: BeautySalonHeroConfig = {
  videoSrc: BEAUTY_SALON_HERO_LOOP,
  poster: BEAUTY_SALON_HERO_POSTER,
  businessName: BEAUTY_SALON_GENERIC_NAME,
  phone: "",
  tagline: "COLOR · BLOWOUTS · SAME-DAY CHAIRS",
  primaryCta: { label: "BOOK AN APPOINTMENT" },
  secondaryCta: { label: "TEXT US", href: "#book" },
  bg: "#050507",
};

export function mergeBeautySalonHero(
  tenantHero?: Partial<BeautySalonHeroConfig> | null,
  overrides?: Partial<BeautySalonHeroConfig> | null,
): BeautySalonHeroConfig {
  const merged = { ...beautySalonHeroDefaults, ...compactDefined(tenantHero), ...compactDefined(overrides) };
  const businessName = (merged.businessName || BEAUTY_SALON_GENERIC_NAME).trim() || BEAUTY_SALON_GENERIC_NAME;
  const phone = (merged.phone || "").trim();
  return { ...merged, businessName, phone };
}

export function liveCallHref(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 10) return "";
  return `tel:${digits}`;
}