/**
 * Which hero a dataset lead's personalized preview shows.
 * Approved custom hero from /master wins; otherwise a stable plumbing grid tile.
 * Pure module.
 */

import { VISUAL_MODE_CUSTOM, VISUAL_STATUS_APPROVED } from "./outreach-desk.ts";
import { resolveLeadHeroMedia, type LeadHeroMediaInput } from "./resolve-lead-hero-media.ts";

export type LeadHeroInput = LeadHeroMediaInput;

export type LeadHero =
  | { source: "custom"; stillUrl: string; videoUrl: string; tileId?: undefined; overlay: boolean; tier?: "default" | "custom_upgraded" }
  | { source: "niche_default"; stillUrl: string; videoUrl: string; tileId?: undefined; overlay: boolean; tier?: "default" | "custom_upgraded" }
  | { source: "sheet_tile"; stillUrl: string; videoUrl: string; tileId: string; overlay: boolean; tier?: "default" | "custom_upgraded" }
  | { source: "default"; stillUrl: ""; videoUrl: ""; tileId?: undefined; overlay: boolean; tier?: "default" | "custom_upgraded" };

/** Hosted (https) or same-origin media only; never data: URLs or relative junk. */
export function isRenderableHeroUrl(value: string | null | undefined): boolean {
  const url = (value ?? "").trim();
  if (!url || url.length > 2000 || /\s/.test(url) || url.includes("..")) return false;
  if (/^https:\/\//i.test(url)) return true;
  return /^\/(media|api\/shop-media|api\/hero|api\/hero-video)\//.test(url);
}

export function isApprovedCustomHero(input: LeadHeroInput): boolean {
  return (
    input.visualMode === VISUAL_MODE_CUSTOM &&
    input.visualStatus === VISUAL_STATUS_APPROVED &&
    isRenderableHeroUrl(input.heroImageUrl)
  );
}

export function resolveLeadHero(input: LeadHeroInput): LeadHero {
  const media = resolveLeadHeroMedia(input);
  if (media.source === "sheet_tile") {
    return {
      source: "sheet_tile",
      stillUrl: media.stillUrl,
      videoUrl: media.videoUrl,
      tileId: media.tileId ?? "",
      overlay: media.overlay,
      tier: media.tier,
    };
  }
  if (media.source === "default") {
    return { source: "default", stillUrl: "", videoUrl: "", overlay: media.overlay, tier: media.tier };
  }
  return {
    source: media.source,
    stillUrl: media.stillUrl,
    videoUrl: media.videoUrl,
    overlay: media.overlay,
    tier: media.tier,
  };
}

export { resolveLeadHeroMedia, type LeadHeroMedia, type LeadHeroMediaInput } from "./resolve-lead-hero-media.ts";
