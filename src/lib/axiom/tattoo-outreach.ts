/**
 * Tattoo studio outreach landing (`/t/{slug}?niche=tattoo`).
 * Media paths mirror `niche-default-heroes.ts` (no import — avoids outreach batch cycle).
 */

import { emptyOutreachTenant, formatPhone, type OutreachTenant } from "./plumber-outreach.ts";

export { emptyOutreachTenant, formatPhone };
export type { OutreachTenant };

export const TATTOO_GENERIC_NAME = "YOUR INK STUDIO";
export const TATTOO_UNLOCK_CTA = "$1 14-Day Trial / First Booked Session";

export const TATTOO_LEGACY_HERO_LOOP = "/media/tattoo-default.mp4";
export const TATTOO_LEGACY_HERO_POSTER = "/media/tattoo-default-hero.jpg";
export const TATTOO_DEFAULT_HERO_LOOP = "/media/tattoo-shop-default-hero.mp4";
export const TATTOO_DEFAULT_HERO_POSTER = "/media/tattoo-shop-default-hero.png";
export const TATTOO_DEFAULT_HERO_LOOP_FALLBACK = TATTOO_LEGACY_HERO_LOOP;
export const TATTOO_DEFAULT_HERO_POSTER_FALLBACK = TATTOO_LEGACY_HERO_POSTER;

export function isTattooCampaign(value?: string | null): boolean {
  const v = (value ?? "").trim().toLowerCase();
  if (!v) return false;
  if (v.includes("taxidermy") || v.includes("piercing-only")) return false;
  return (
    v === "tattoo" ||
    v === "tattoo_shop" ||
    v === "tattoo_studio" ||
    v === "tattoo_parlor" ||
    v === "ink_studio" ||
    v.includes("tattoo_shop") ||
    v.includes("tattoo-shop") ||
    v.includes("tattoo shop") ||
    v.includes("tattoo studio") ||
    v.includes("tattoo-studio") ||
    v.includes("tattoo_studio") ||
    v.includes("tattoo parlor") ||
    v.includes("tattoo-parlor") ||
    v.includes("tattoo_parlor") ||
    v.includes("ink studio") ||
    v.includes("ink-studio") ||
    v.includes("ink_studio") ||
    (v.includes("tattoo") && !v.includes("taxidermy")) ||
    v.includes("tattoo-default") ||
    v.includes("tattoo-shop-default")
  );
}

export function tattooCampaignPath(slug: string, opts?: { greet?: boolean; studio?: boolean }): string {
  const safe =
    slug
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64) || "obsidian-ink";
  const params = new URLSearchParams({ niche: "tattoo" });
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

export type TattooDefaultHeroConfig = {
  videoSrc: string;
  poster: string;
  businessName: string;
  phone: string;
  plaqueBusinessLine: string;
  plaquePhoneLine: string;
  plaqueOverlayStyle?: Record<string, string>;
  tagline: string;
  primaryCta: { label: string; href?: string };
  secondaryCta: { label: string; href: string };
  bg: string;
};

export const tattooDefaultHeroDefaults: TattooDefaultHeroConfig = {
  videoSrc: TATTOO_DEFAULT_HERO_LOOP,
  poster: TATTOO_DEFAULT_HERO_POSTER,
  businessName: TATTOO_GENERIC_NAME,
  phone: "",
  plaqueBusinessLine: TATTOO_GENERIC_NAME,
  plaquePhoneLine: "",
  tagline: "CUSTOM INK · FLASH · BY APPOINTMENT",
  primaryCta: { label: "CALL" },
  secondaryCta: { label: "BOOK SESSION", href: "#book" },
  bg: "#050507",
};

export function mergeTattooDefaultHero(
  tenantHero?: Partial<TattooDefaultHeroConfig> | null,
  overrides?: Partial<TattooDefaultHeroConfig> | null,
): TattooDefaultHeroConfig {
  const merged = { ...tattooDefaultHeroDefaults, ...compactDefined(tenantHero), ...compactDefined(overrides) };
  const businessName = (merged.businessName || TATTOO_GENERIC_NAME).trim() || TATTOO_GENERIC_NAME;
  const phone = (merged.phone || "").trim();
  return { ...merged, businessName, phone };
}

export function liveCallHref(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 10) return "";
  return `tel:${digits}`;
}