/**
 * Auto repair outreach landing (`/t/{slug}?niche=auto_repair`).
 * Media paths mirror `niche-default-heroes.ts` (no import — avoids outreach batch cycle).
 */

import { emptyOutreachTenant, formatPhone, type OutreachTenant } from "./plumber-outreach.ts";

export { emptyOutreachTenant, formatPhone };
export type { OutreachTenant };

export const AUTO_REPAIR_GENERIC_NAME = "YOUR AUTO SHOP";
export const AUTO_REPAIR_UNLOCK_CTA = "$1 14-Day Trial";

export const AUTO_REPAIR_HERO_LOOP = "/media/auto-mechanic-default-hero.mp4";
export const AUTO_REPAIR_HERO_POSTER = "/media/auto-mechanic-default-hero.jpg";
/** When the MP4 loop is absent, the hero stays on the default poster. */
export const AUTO_REPAIR_HERO_LOOP_FALLBACK = "";
export const AUTO_REPAIR_HERO_POSTER_FALLBACK = AUTO_REPAIR_HERO_POSTER;

export function isAutoRepairCampaign(value?: string | null): boolean {
  const v = (value ?? "").trim().toLowerCase();
  if (!v) return false;
  return (
    v === "auto" ||
    v === "auto_repair" ||
    v === "autorepair" ||
    v.includes("auto repair") ||
    v.includes("auto-repair") ||
    v.includes("body shop") ||
    v.includes("collision") ||
    v.includes("mechanic") ||
    v.includes("mobile mechanic") ||
    v.includes("automotive") ||
    (v.includes("auto") && !v.includes("automatic") && !v.includes("automation"))
  );
}

export function autoRepairCampaignPath(slug: string, opts?: { greet?: boolean; studio?: boolean }): string {
  const safe =
    slug
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64) || "rogue-auto";
  const params = new URLSearchParams({ niche: "auto_repair" });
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

export type AutoRepairHeroConfig = {
  videoSrc: string;
  poster: string;
  businessName: string;
  phone: string;
  signText: string;
  signOverlayStyle?: Record<string, string>;
  tagline: string;
  primaryCta: { label: string; href?: string };
  secondaryCta: { label: string; href: string };
  bg: string;
};

export const autoRepairHeroDefaults: AutoRepairHeroConfig = {
  videoSrc: AUTO_REPAIR_HERO_LOOP,
  poster: AUTO_REPAIR_HERO_POSTER,
  businessName: AUTO_REPAIR_GENERIC_NAME,
  phone: "",
  signText: AUTO_REPAIR_GENERIC_NAME,
  tagline: "DIAGNOSTICS · BRAKES · SAME-DAY TURNAROUND",
  primaryCta: { label: "CALL" },
  secondaryCta: { label: "BOOK", href: "#book" },
  bg: "#050507",
};

export function mergeAutoRepairHero(
  tenantHero?: Partial<AutoRepairHeroConfig> | null,
  overrides?: Partial<AutoRepairHeroConfig> | null,
): AutoRepairHeroConfig {
  const merged = { ...autoRepairHeroDefaults, ...compactDefined(tenantHero), ...compactDefined(overrides) };
  const businessName = (merged.businessName || AUTO_REPAIR_GENERIC_NAME).trim() || AUTO_REPAIR_GENERIC_NAME;
  const phone = (merged.phone || "").trim();
  return { ...merged, businessName, phone };
}

export function liveCallHref(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 10) return "";
  return `tel:${digits}`;
}