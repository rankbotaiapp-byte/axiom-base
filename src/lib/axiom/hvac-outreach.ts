/**
 * HVAC outreach landing (`/t/{slug}?niche=hvac`).
 * Media paths mirror `niche-default-heroes.ts` (no import — avoids outreach batch cycle).
 */

import { emptyOutreachTenant, formatPhone, type OutreachTenant } from "./plumber-outreach.ts";

export { emptyOutreachTenant, formatPhone };
export type { OutreachTenant };

export const HVAC_GENERIC_NAME = "YOUR HVAC CO.";
export const HVAC_UNLOCK_CTA = "$1 14-Day Trial";

export const HVAC_HERO_LOOP = "/media/hvac-default-hero-anmation.mp4";
export const HVAC_HERO_POSTER = "/media/hvac-default-hero-anmation.png";
/** Avoid untracked legacy `/media/hvac-hero-animation.*` URLs — poster-only if primary fails. */
export const HVAC_HERO_LOOP_FALLBACK = "";
export const HVAC_HERO_POSTER_FALLBACK = "";

export function isHvacCampaign(value?: string | null): boolean {
  const v = (value ?? "").trim().toLowerCase();
  if (!v) return false;
  return (
    v === "hvac" ||
    v.includes("hvac") ||
    v.includes("heating") ||
    v.includes("cooling") ||
    v.includes("furnace") ||
    v.includes("air conditioning") ||
    v.includes("air-conditioning") ||
    v.includes("a/c") ||
    v.includes("heat pump") ||
    v.includes("heat-pump")
  );
}

export function hvacCampaignPath(slug: string, opts?: { greet?: boolean; studio?: boolean }): string {
  const safe = slug.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64) || "rogue-hvac";
  const params = new URLSearchParams({ niche: "hvac" });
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

export type HvacHeroConfig = {
  videoSrc: string;
  poster: string;
  businessName: string;
  phone: string;
  billboardText: string;
  vanPanelText: string;
  billboardOverlayStyle?: Record<string, string>;
  vanOverlayStyle?: Record<string, string>;
  tagline: string;
  primaryCta: { label: string; href?: string };
  secondaryCta: { label: string; href: string };
  bg: string;
};

export const hvacHeroDefaults: HvacHeroConfig = {
  videoSrc: HVAC_HERO_LOOP,
  poster: HVAC_HERO_POSTER,
  businessName: HVAC_GENERIC_NAME,
  phone: "",
  billboardText: HVAC_GENERIC_NAME,
  vanPanelText: "",
  tagline: "24/7 COMFORT · SAME-DAY DISPATCH",
  primaryCta: { label: "CALL" },
  secondaryCta: { label: "BOOK", href: "#book" },
  bg: "#050507",
};

export function mergeHvacHero(
  tenantHero?: Partial<HvacHeroConfig> | null,
  overrides?: Partial<HvacHeroConfig> | null,
): HvacHeroConfig {
  const merged = { ...hvacHeroDefaults, ...compactDefined(tenantHero), ...compactDefined(overrides) };
  const businessName = (merged.businessName || HVAC_GENERIC_NAME).trim() || HVAC_GENERIC_NAME;
  const phone = (merged.phone || "").trim();
  return { ...merged, businessName, phone };
}

export function liveCallHref(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 10) return "";
  return `tel:${digits}`;
}