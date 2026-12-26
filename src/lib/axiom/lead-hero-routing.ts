/**
 * Deterministic hero routing for preloaded_leads (pure — no I/O).
 */

import { parseDatasetImages } from "./outreach-desk";
import { nicheDefaultHeroConfig } from "./niche-default-heroes";

export const HERO_STATUSES = ["auto_default_ready", "needs_axiom_recreation", "custom_axiom_uploaded"] as const;
export type HeroStatus = (typeof HERO_STATUSES)[number];

/** Two-track queue: stocked niche default vs makeover vs owner-upgraded custom. */
export type HeroQueueTrack = "standard_default" | "makeover" | "custom_upgraded" | "unrouted";

export function heroQueueTrack(status: HeroStatus | ""): HeroQueueTrack {
  if (status === "auto_default_ready") return "standard_default";
  if (status === "needs_axiom_recreation") return "makeover";
  if (status === "custom_axiom_uploaded") return "custom_upgraded";
  return "unrouted";
}

export function heroQueueTrackLabel(track: HeroQueueTrack): string {
  switch (track) {
    case "standard_default":
      return "Standard default hero";
    case "makeover":
      return "Needs Axiom makeover";
    case "custom_upgraded":
      return "Custom upgraded hero";
    default:
      return "Unrouted";
  }
}

export const OUTREACH_STATUSES = ["ready_to_fire", "queued", "sent", "held", "replied", "suppressed"] as const;
export type OutreachStatus = (typeof OUTREACH_STATUSES)[number];

/** Lifecycle states the trickle and webhooks write; `suppressed` is terminal. */
export type OutreachLifecycleStatus = Extract<OutreachStatus, "queued" | "sent" | "replied" | "suppressed">;

/** Current values a lead may move from into `target`, so status never moves backwards. */
export function outreachStatusSources(target: OutreachLifecycleStatus): Array<OutreachStatus | ""> {
  switch (target) {
    case "queued":
      return ["", "ready_to_fire", "held"];
    case "sent":
      return ["", "ready_to_fire", "held", "queued"];
    case "replied":
      return ["", "ready_to_fire", "held", "queued", "sent"];
    case "suppressed":
      return ["", "ready_to_fire", "held", "queued", "sent", "replied"];
  }
}

export type LeadRoutingInput = {
  id?: string;
  tradeType?: string | null;
  tradeLabel?: string | null;
  niche?: string | null;
  datasetImages?: unknown;
  heroImageUrl?: string | null;
  heroVideoUrl?: string | null;
  customHeroUrl?: string | null;
  customHeroImageUrl?: string | null;
  customHeroMp4Url?: string | null;
  heroOverlayEnabled?: boolean | null;
  website?: string | null;
  hasWebsite?: boolean | null;
  shopId?: string | null;
  claimed?: boolean | null;
  visualMode?: string | null;
  visualStatus?: string | null;
  heroStatus?: string | null;
  outreachStatus?: string | null;
};

const AXIOM_DEFAULT_PREFIXES = [
  "/media/axio-plumber-hero",
  "/media/plumbing-emergency-hero",
  "/media/infrastructure-hero-animation",
  "/media/electrical-default-hero",
  "/media/electrical-hero-animation",
  "/media/hvac-default-hero",
  "/media/hvac-default-hero-anmation",
  "/media/hvac-hero-animation",
  "/media/auto-mechanic-default-hero",
  "/media/auto-repair-default-hero",
  "/media/auto-repair-default",
  "/media/fishing-default-hero",
  "/media/fishing-hero",
  "/media/hunting-guide-default",
  "/media/hunting-hero",
  "/media/barber-default-hero",
  "/media/barber-default-hero-animation",
  "/media/barber-default",
  "/media/tattoo-default-hero",
  "/media/tattoo-default",
  "/media/tattoo-shop-default-hero",
  "/media/beauty-salon-default-hero",
];

function isAxiomStockHeroUrl(url: string): boolean {
  const u = url.trim();
  if (!u) return true;
  return AXIOM_DEFAULT_PREFIXES.some((p) => u.startsWith(p));
}

/** True when the row carries scraped / GBP / storefront photography (not an Axiom stock loop). */
export function leadHasWebImages(input: LeadRoutingInput): boolean {
  const images = parseDatasetImages(input.datasetImages);
  if (images.length > 0) return true;
  const hero = String(input.heroImageUrl ?? input.customHeroUrl ?? "").trim();
  if (!hero) return false;
  if (hero.startsWith("data:")) return true;
  return !isAxiomStockHeroUrl(hero);
}

export function leadHasStorefront(input: LeadRoutingInput): boolean {
  if (input.shopId && String(input.shopId).trim()) return true;
  if (input.claimed === true) return true;
  const site = String(input.website ?? "").trim();
  if (site.length > 6 && input.hasWebsite !== false) return true;
  return false;
}

export function parseHeroStatus(raw: unknown): HeroStatus | "" {
  const v = String(raw ?? "").trim();
  return (HERO_STATUSES as readonly string[]).includes(v) ? (v as HeroStatus) : "";
}

export function parseOutreachStatus(raw: unknown): OutreachStatus | "" {
  const v = String(raw ?? "").trim();
  return (OUTREACH_STATUSES as readonly string[]).includes(v) ? (v as OutreachStatus) : "";
}

export function isCustomAxiomUploaded(input: LeadRoutingInput): boolean {
  const status = parseHeroStatus(input.heroStatus);
  if (status === "custom_axiom_uploaded") return true;
  const custom =
    String(input.customHeroImageUrl ?? "").trim() ||
    String(input.customHeroMp4Url ?? "").trim() ||
    String(input.customHeroUrl ?? "").trim();
  if (custom && !isAxiomStockHeroUrl(custom)) return true;
  return input.visualMode === "custom_hero" && input.visualStatus === "approved";
}

export type ClassifiedRoute = {
  path: "A" | "B" | "custom";
  heroStatus: HeroStatus;
  outreachStatus: OutreachStatus;
  hasWebImages: boolean;
  hasStorefront: boolean;
  defaultVideoUrl: string;
  defaultPosterUrl: string;
};

/** Classify a row for backfill / display (does not write). */
export function classifyLeadHeroRoute(input: LeadRoutingInput): ClassifiedRoute {
  const tradeType = String(input.tradeType ?? input.niche ?? "plumbing");
  const tradeLabel = String(input.tradeLabel ?? "");
  const defaults = nicheDefaultHeroConfig(tradeType, tradeLabel);
  const hasWebImages = leadHasWebImages(input);
  const hasStorefront = leadHasStorefront(input);

  if (isCustomAxiomUploaded(input)) {
    return {
      path: "custom",
      heroStatus: "custom_axiom_uploaded",
      outreachStatus: "ready_to_fire",
      hasWebImages,
      hasStorefront,
      defaultVideoUrl: defaults.videoUrl,
      defaultPosterUrl: defaults.posterUrl,
    };
  }

  if (hasWebImages || hasStorefront) {
    return {
      path: "B",
      heroStatus: "needs_axiom_recreation",
      outreachStatus: "held",
      hasWebImages,
      hasStorefront,
      defaultVideoUrl: defaults.videoUrl,
      defaultPosterUrl: defaults.posterUrl,
    };
  }

  return {
    path: "A",
    heroStatus: "auto_default_ready",
    outreachStatus: "ready_to_fire",
    hasWebImages,
    hasStorefront,
    defaultVideoUrl: defaults.videoUrl,
    defaultPosterUrl: defaults.posterUrl,
  };
}