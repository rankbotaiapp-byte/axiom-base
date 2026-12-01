/**
 * Which hero a dataset lead's personalized preview shows.
 * Approved custom hero from /master wins; otherwise a stable plumbing grid tile.
 * Pure module.
 */

import { sheetTileUrl, sheetsForNiche, tilesForNiche, PRIMARY_NICHE } from "../../config/niche-sheets.ts";
import { VISUAL_MODE_CUSTOM, VISUAL_STATUS_APPROVED } from "./outreach-desk.ts";
import { findCustomLeadHero } from "./custom-lead-heroes.ts";

export type LeadHeroInput = {
  leadSlug: string;
  niche?: string | null;
  visualMode?: string | null;
  visualStatus?: string | null;
  heroImageUrl?: string | null;
  heroVideoUrl?: string | null;
  /** Matched against the hand-made hero table (custom-lead-heroes.ts). */
  businessName?: string | null;
  phone?: string | null;
};

export type LeadHero =
  | { source: "custom"; stillUrl: string; videoUrl: string; tileId?: undefined }
  | { source: "sheet_tile"; stillUrl: string; videoUrl: ""; tileId: string }
  | { source: "default"; stillUrl: ""; videoUrl: ""; tileId?: undefined };

/** Hosted (https) or same-origin media only; never data: URLs or relative junk. */
export function isRenderableHeroUrl(value: string | null | undefined): boolean {
  const url = (value ?? "").trim();
  if (!url || url.length > 2000 || /\s/.test(url) || url.includes("..")) return false;
  if (/^https:\/\//i.test(url)) return true;
  return /^\/(media|api\/shop-media|api\/hero|api\/hero-video)\//.test(url);
}

function stableIndex(key: string, size: number): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % size;
}

export function isApprovedCustomHero(input: LeadHeroInput): boolean {
  return (
    input.visualMode === VISUAL_MODE_CUSTOM &&
    input.visualStatus === VISUAL_STATUS_APPROVED &&
    isRenderableHeroUrl(input.heroImageUrl)
  );
}

export function resolveLeadHero(input: LeadHeroInput): LeadHero {
  if (isApprovedCustomHero(input)) {
    const videoUrl = isRenderableHeroUrl(input.heroVideoUrl) && /\.(mp4|webm)(\?|$)/i.test(input.heroVideoUrl ?? "")
      ? String(input.heroVideoUrl).trim()
      : "";
    return { source: "custom", stillUrl: String(input.heroImageUrl).trim(), videoUrl };
  }
  const assigned = findCustomLeadHero({ businessName: input.businessName, phone: input.phone });
  if (assigned) return { source: "custom", stillUrl: assigned.stillUrl, videoUrl: "" };
  const niche = sheetsForNiche(input.niche).length ? String(input.niche) : PRIMARY_NICHE;
  const tiles = tilesForNiche(niche);
  const sheet = sheetsForNiche(niche)[0];
  if (!tiles.length || !sheet) return { source: "default", stillUrl: "", videoUrl: "" };
  const tile = tiles[stableIndex(input.leadSlug || "lead", tiles.length)]!;
  return { source: "sheet_tile", stillUrl: sheetTileUrl(tile, sheet.niche), videoUrl: "", tileId: tile.id };
}
