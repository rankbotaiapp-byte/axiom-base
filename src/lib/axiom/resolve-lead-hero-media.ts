/**
 * Single resolver for lead hero media + overlay tier (pure — no I/O).
 * Used by /master, outreach dispatch, `/t/[slug]`, and landing previews.
 */

import { sheetsForNiche, tilesForNiche, sheetTileUrl, PRIMARY_NICHE } from "../../config/niche-sheets.ts";
import { findCustomLeadHero } from "./custom-lead-heroes.ts";
import { isRenderableHeroUrl } from "./lead-hero.ts";
import { classifyGuideServiceBucket } from "./guide-service-classify.ts";
import { GENERIC_GUIDE_FALLBACK_LOOP, nicheDefaultHeroConfig } from "./niche-default-heroes.ts";
import { parseHeroStatus } from "./lead-hero-routing.ts";
import { VISUAL_MODE_CUSTOM, VISUAL_STATUS_APPROVED } from "./outreach-desk.ts";

export type LeadHeroMediaTier = "default" | "custom_upgraded";

export type LeadHeroMediaInput = {
  leadSlug: string;
  niche?: string | null;
  tradeType?: string | null;
  tradeLabel?: string | null;
  businessName?: string | null;
  phone?: string | null;
  visualMode?: string | null;
  visualStatus?: string | null;
  heroImageUrl?: string | null;
  heroVideoUrl?: string | null;
  /** Legacy single URL (0124). */
  customHeroUrl?: string | null;
  customHeroImageUrl?: string | null;
  customHeroMp4Url?: string | null;
  heroOverlayEnabled?: boolean | null;
  heroStatus?: string | null;
};

export type LeadHeroMedia = {
  tier: LeadHeroMediaTier;
  source: "custom" | "niche_default" | "sheet_tile" | "default";
  stillUrl: string;
  videoUrl: string;
  overlay: boolean;
  tileId?: string;
};

function stableIndex(key: string, size: number): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % size;
}

function isVideoUrl(url: string): boolean {
  return /\.(mp4|webm)(\?|$)/i.test(url.trim());
}

function coalesceCustomUrls(input: LeadHeroMediaInput): { image: string; mp4: string } {
  const image =
    String(input.customHeroImageUrl ?? "").trim() ||
    (() => {
      const legacy = String(input.customHeroUrl ?? "").trim();
      if (legacy && !isVideoUrl(legacy)) return legacy;
      return "";
    })();
  const mp4 =
    String(input.customHeroMp4Url ?? "").trim() ||
    (() => {
      const legacy = String(input.customHeroUrl ?? "").trim();
      if (legacy && isVideoUrl(legacy)) return legacy;
      return "";
    })();
  return { image, mp4 };
}

function approvedMasterHero(input: LeadHeroMediaInput): { still: string; video: string } | null {
  if (input.visualMode !== VISUAL_MODE_CUSTOM || input.visualStatus !== VISUAL_STATUS_APPROVED) return null;
  const still = String(input.heroImageUrl ?? "").trim();
  if (!isRenderableHeroUrl(still)) return null;
  const video = isRenderableHeroUrl(input.heroVideoUrl) && isVideoUrl(String(input.heroVideoUrl ?? ""))
    ? String(input.heroVideoUrl).trim()
    : "";
  return { still, video };
}

export function leadHasCustomHeroUpgrade(input: LeadHeroMediaInput): boolean {
  const { image, mp4 } = coalesceCustomUrls(input);
  if (isRenderableHeroUrl(image) || isRenderableHeroUrl(mp4)) return true;
  if (parseHeroStatus(input.heroStatus) === "custom_axiom_uploaded") return true;
  return Boolean(approvedMasterHero(input));
}

export function resolveLeadHeroMedia(input: LeadHeroMediaInput): LeadHeroMedia {
  const overlayDefault = input.heroOverlayEnabled !== false;

  const { image: customImage, mp4: customMp4 } = coalesceCustomUrls(input);
  const customStill = isRenderableHeroUrl(customImage) ? customImage : "";
  const customVideo = isRenderableHeroUrl(customMp4) && isVideoUrl(customMp4) ? customMp4 : "";
  if (customStill || customVideo) {
    const stillUrl = customStill || customVideo;
    return {
      tier: "custom_upgraded",
      source: "custom",
      stillUrl,
      videoUrl: customVideo,
      overlay: overlayDefault,
    };
  }

  const approved = approvedMasterHero(input);
  if (approved) {
    return {
      tier: "custom_upgraded",
      source: "custom",
      stillUrl: approved.still,
      videoUrl: approved.video,
      overlay: overlayDefault,
    };
  }

  if (parseHeroStatus(input.heroStatus) === "custom_axiom_uploaded") {
    const still =
      (isRenderableHeroUrl(input.heroImageUrl) ? String(input.heroImageUrl).trim() : "") ||
      (isRenderableHeroUrl(input.customHeroUrl) && !isVideoUrl(String(input.customHeroUrl ?? ""))
        ? String(input.customHeroUrl).trim()
        : "");
    const video =
      isRenderableHeroUrl(input.heroVideoUrl) && isVideoUrl(String(input.heroVideoUrl ?? ""))
        ? String(input.heroVideoUrl).trim()
        : "";
    if (still || video) {
      return {
        tier: "custom_upgraded",
        source: "custom",
        stillUrl: still || video,
        videoUrl: video,
        overlay: overlayDefault,
      };
    }
  }

  const assigned = findCustomLeadHero({ businessName: input.businessName, phone: input.phone });
  if (assigned) {
    return {
      tier: "custom_upgraded",
      source: "custom",
      stillUrl: assigned.stillUrl,
      videoUrl: "",
      overlay: true,
    };
  }

  const guideBucket = classifyGuideServiceBucket({
    tradeType: input.tradeType,
    tradeLabel: input.tradeLabel,
    businessName: input.businessName,
    niche: input.niche,
  });

  const nicheHint = {
    businessName: input.businessName,
    niche: input.niche,
    tradeLabel: input.tradeLabel,
  };

  if (parseHeroStatus(input.heroStatus) === "auto_default_ready") {
    const cfg = nicheDefaultHeroConfig(
      String(input.tradeType ?? input.niche ?? "plumbing"),
      String(input.tradeLabel ?? ""),
      nicheHint,
    );
    const videoUrl =
      (isRenderableHeroUrl(input.heroVideoUrl) ? String(input.heroVideoUrl).trim() : "") || cfg.videoUrl;
    const stillUrl = isRenderableHeroUrl(cfg.posterUrl) ? cfg.posterUrl : "";
    return { tier: "default", source: "niche_default", stillUrl, videoUrl, overlay: overlayDefault };
  }

  if (guideBucket === "generic_guide") {
    const cfg = nicheDefaultHeroConfig(String(input.tradeType ?? "guide"), String(input.tradeLabel ?? ""), nicheHint);
    return {
      tier: "default",
      source: "niche_default",
      stillUrl: isRenderableHeroUrl(cfg.posterUrl) ? cfg.posterUrl : "",
      videoUrl: GENERIC_GUIDE_FALLBACK_LOOP,
      overlay: overlayDefault,
    };
  }

  if (guideBucket === "fishing" || guideBucket === "hunting") {
    const cfg = nicheDefaultHeroConfig(String(input.tradeType ?? guideBucket), String(input.tradeLabel ?? ""), nicheHint);
    const stillUrl = isRenderableHeroUrl(cfg.posterUrl) ? cfg.posterUrl : "";
    return {
      tier: "default",
      source: "niche_default",
      stillUrl,
      videoUrl: cfg.videoUrl,
      overlay: overlayDefault,
    };
  }

  const niche = sheetsForNiche(input.niche).length ? String(input.niche) : PRIMARY_NICHE;
  const tiles = tilesForNiche(niche);
  const sheet = sheetsForNiche(niche)[0];
  if (!tiles.length || !sheet) return { tier: "default", source: "default", stillUrl: "", videoUrl: "", overlay: true };
  const tile = tiles[stableIndex(input.leadSlug || "lead", tiles.length)]!;
  const still = sheetTileUrl(tile, sheet.niche);
  return {
    tier: "default",
    source: "sheet_tile",
    stillUrl: still,
    videoUrl: "",
    overlay: true,
    tileId: tile.id,
  };
}