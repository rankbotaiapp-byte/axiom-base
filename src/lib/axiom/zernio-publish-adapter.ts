/**
 * Dry-run Zernio + Graph publish shape — documents media/link handling per platform.
 * Live Zernio `createPost` carries caption text plus `mediaItems` when a public HTTPS proof URL is available.
 */

import { composeSocialPublishJob } from "./autopilot-content.ts";
import { buildChannelReadyPayloads } from "./autopilot-publish.ts";

export type SocialPublishMediaAnalysis = {
  publicUrl: string;
  extension: string;
  httpsOk: boolean;
  graphImageReady: boolean;
  zernioCompatible: boolean;
  notes: string[];
};

const ZERNIO_CHANNEL_MAP: Record<string, string> = {
  facebook: "facebook",
  instagram: "instagram",
  gbp: "googlebusiness",
  google_business: "googlebusiness",
};

const GRAPH_IMAGE_EXT = new Set(["jpg", "jpeg", "png"]);

/** Public HTTPS URL required for Graph/Zernio downstream; flags WebP vs JPG/PNG. */
export function analyzeSocialPublishMedia(origin: string, stillUrl: string): SocialPublishMediaAnalysis {
  const notes: string[] = [];
  const trimmed = stillUrl.trim();
  let publicUrl = trimmed;
  if (trimmed.startsWith("/")) {
    const base = origin.replace(/\/$/, "");
    publicUrl = `${base}${trimmed}`;
  }
  const ext = (publicUrl.split("?")[0]?.match(/\.([a-z0-9]+)$/i)?.[1] ?? "").toLowerCase();
  const httpsOk = /^https:\/\//i.test(publicUrl);
  if (!httpsOk) notes.push("non-HTTPS origin — Graph/Zernio require public HTTPS in production");
  const graphImageReady = httpsOk && GRAPH_IMAGE_EXT.has(ext);
  if (ext === "webp") {
    notes.push(
      "WebP: block raw sheet URL on Instagram Graph — use stampOutgoingStill JPEG upload or fail fast",
    );
  } else if (graphImageReady) {
    notes.push(`${ext.toUpperCase()} still: Graph image_url ready`);
  } else if (ext) {
    notes.push(`unusual extension .${ext}`);
  }
  return {
    publicUrl,
    extension: ext || "unknown",
    httpsOk,
    graphImageReady,
    zernioCompatible: httpsOk && Boolean(ext),
    notes,
  };
}

export type LivePublishMediaGate = {
  ok: boolean;
  publishUrl: string;
  retryableError: string;
  conversion: "none" | "jpeg_upload" | "blocked";
};

/**
 * Gate before calling Meta Graph / GBP with an image URL.
 * Instagram publishInstagramLive requires HTTPS; WebP must be converted upstream.
 */
export function gateLiveSocialPublishMedia(origin: string, imageUrl: string): LivePublishMediaGate {
  const url = (imageUrl || "").trim();
  if (!url) {
    return { ok: false, publishUrl: "", retryableError: "publish_media_missing", conversion: "blocked" };
  }
  const analysis = analyzeSocialPublishMedia(origin, url.startsWith("/") ? url : url.replace(/^https?:\/\/[^/]+/i, "") || url);
  const direct = /^https:\/\//i.test(url) ? url : analysis.publicUrl;
  if (analysis.graphImageReady) {
    return { ok: true, publishUrl: direct, retryableError: "", conversion: "none" };
  }
  if (analysis.extension === "webp") {
    if (analysis.httpsOk) {
      return {
        ok: false,
        publishUrl: direct,
        retryableError: "publish_media_webp: JPEG sibling required before Instagram Graph",
        conversion: "blocked",
      };
    }
    return {
      ok: false,
      publishUrl: direct,
      retryableError: "publish_media_https_required",
      conversion: "blocked",
    };
  }
  if (!analysis.httpsOk) {
    return {
      ok: false,
      publishUrl: direct,
      retryableError: "publish_media_https_required",
      conversion: "blocked",
    };
  }
  return {
    ok: false,
    publishUrl: direct,
    retryableError: `publish_media_format_${analysis.extension}`,
    conversion: "blocked",
  };
}

export function markGraphPublishUsedJpegConversion(publishUrl: string): LivePublishMediaGate {
  return { ok: true, publishUrl, retryableError: "", conversion: "jpeg_upload" };
}

export type ZernioAdapterDryRunPayload = {
  mode: "dry_run";
  zernioCreatePost: {
    content: string;
    platforms: Array<{ platform: string; accountId: string }>;
    mediaItems?: Array<{ type: "image"; url: string }>;
    scheduledFor?: string;
    publishNow?: boolean;
  };
  graphParallel: ReturnType<typeof composeSocialPublishJob>;
  channelReady: ReturnType<typeof buildChannelReadyPayloads>;
  linkHandling: {
    facebook: string;
    instagram: string;
    googleBusiness: string;
    zernioCaptionOnly: string;
    zernioMedia: string;
  };
  liveMediaGate: LivePublishMediaGate;
};

export function buildZernioAdapterDryRunPayload(input: {
  caption: string;
  stillUrl: string;
  funnelUrl: string;
  bookUrl: string;
  origin: string;
  scheduledFor: string;
  channels: string[];
  /** When set (simulates stampOutgoingStill JPEG upload), used for Graph image_url checks. */
  graphPublishImageUrl?: string;
}): ZernioAdapterDryRunPayload {
  const media = analyzeSocialPublishMedia(input.origin, input.stillUrl);
  const graphImage = input.graphPublishImageUrl?.trim() || media.publicUrl;
  const zernioImage = /^https:\/\//i.test(graphImage) ? graphImage : media.httpsOk ? media.publicUrl : "";
  const liveMediaGate = gateLiveSocialPublishMedia(input.origin, graphImage);
  const platforms = input.channels
    .map((ch) => {
      const platform = ZERNIO_CHANNEL_MAP[ch] ?? ch;
      return { platform, accountId: `dry_run_${platform}` };
    })
    .filter((row) => row.platform);
  const graphParallel = composeSocialPublishJob({
    caption: input.caption,
    storefrontUrl: input.funnelUrl,
    imageUrl: graphImage,
  });
  const channelReady = buildChannelReadyPayloads({
    stillUrl: input.stillUrl,
    caption: input.caption,
    bookUrl: input.bookUrl,
    claimUrl: input.funnelUrl,
    origin: input.origin,
  });
  return {
    mode: "dry_run",
    zernioCreatePost: {
      content: input.caption,
      platforms,
      ...(zernioImage ? { mediaItems: [{ type: "image" as const, url: zernioImage }] } : {}),
      scheduledFor: input.scheduledFor,
      publishNow: false,
    },
    graphParallel,
    channelReady,
    liveMediaGate,
    linkHandling: {
      facebook: "body.link when HTTPS funnel URL (composeSocialPublishJob)",
      instagram: "image_url must be public HTTPS JPEG/PNG (publishInstagramLive)",
      googleBusiness: "callToAction BOOK url on local post body + HTTPS image when media attached",
      zernioCaptionOnly: "Zernio SDK createPost carries content text plus mediaItems when a public HTTPS still is available",
      zernioMedia: zernioImage
        ? "createPost.mediaItems includes the proof imageUrl"
        : "No public HTTPS proof URL — caption only until stamp/storage provides one",
    },
  };
}

export function socialPostStatusAfterDelivery(
  delivered: readonly { ok: boolean }[],
  lastError: string,
): "published" | "approved" {
  const published = delivered.some((row) => row.ok);
  if (published) return "published";
  return "approved";
}

export function isRetryablePublishFailure(status: "published" | "approved", lastError: string): boolean {
  return status === "approved" && Boolean(lastError.trim()) && lastError !== "simulation_mode";
}

/** Env + account checklist for one isolated sandbox post (no client profiles). */
export function sandboxSinglePostReadinessChecklist(): string[] {
  return [
    "SOCIAL_PUBLISH_MODE=live (only after verifier passes in simulation)",
    "OUTREACH_MODE=simulation (keep cold outreach off)",
    "ZERNIO_API_KEY — sandbox tenant profile only",
    "Tenant slug with social_billing_status=funded + zernio_profile_ids[] on private test shop",
    "Private FB Page + IG Business + GBP test location connected via Zernio OAuth (not client accounts)",
    "NEXT_PUBLIC_APP_URL / BETTER_AUTH_URL = public HTTPS origin (e.g. https://www.rankbotapp.com)",
    "DATABASE_URL — optional: verify shop_social_posts last_error + status approved on failure",
    "Optional: VERIFY_BASE_URL=http://127.0.0.1:3000 for local funnel/book HTTP checks",
  ];
}