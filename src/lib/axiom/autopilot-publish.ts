/**
 * Autopilot content → web storefront + social publish contract.
 * Pure module: simulation by default, no Graph/GBP network calls.
 */

import { composeAutopilotClip, tradeCopyForNiche } from "../../config/AutopilotContentEngine.ts";
import { AUTOPILOT_TIME_ZONE } from "./autopilot-limits.ts";
import {
  assetPublishKey,
  captionHitsRecent,
  composeProofCaption,
  gbpSafeSummary,
  stripUrlsAndPhones,
} from "./autopilot-caption.ts";
import { assertValidBranding } from "./studio-visual-blueprint.ts";
import { appendPublishAttributionToUrl, type PublishAttributionInput } from "./storefront-attribution.ts";

export const SOCIAL_PUBLISH_TARGETS = [
  "web_storefront",
  "facebook",
  "instagram",
  "google_business",
] as const;
export type SocialPublishTarget = (typeof SOCIAL_PUBLISH_TARGETS)[number];

export const SOCIAL_NETWORK_TARGETS = ["facebook", "instagram", "google_business"] as const;
export type SocialNetworkTarget = (typeof SOCIAL_NETWORK_TARGETS)[number];

/** One pass may fan out to web + three networks once each. */
export const AUTOPILOT_PUBLISH_PER_RUN_CAP = 4;
/** Distinct social/web posts per shop per Pacific day. Does not touch SMS/email caps. */
export const AUTOPILOT_SOCIAL_DAILY_CAP = 4;

export type TenantPublishAsset = {
  stillUrl: string;
  motionUrl: string;
  kind: "image" | "loop-video";
};

export type TenantPublishCopy = {
  shopName: string;
  tradeLabel: string;
  caption: string;
  cta: string;
  bookUrl: string;
  claimUrl: string;
};

export type TenantPublishBundle = {
  shopId: string;
  slug: string;
  niche: string;
  asset: TenantPublishAsset;
  copy: TenantPublishCopy;
  targets: SocialPublishTarget[];
  idempotencyKey: string;
  approved: boolean;
  rejectReason?: string;
};

export type WebPresencePreview = {
  stillUrl: string;
  motionUrl: string;
  caption: string;
  bookUrl: string;
  applied: boolean;
  skippedReason?: string;
};

export type ShopBrandingSnapshot = {
  shopName: string;
  phone?: string;
  tagline?: string;
};

export type PublishLedgerEntry = {
  key: string;
  shopId: string;
  target: SocialPublishTarget;
  day: string;
  status: string;
};

export type SocialPublishIntent = {
  target: SocialPublishTarget;
  bundle: TenantPublishBundle;
  payload: Record<string, unknown>;
};

export type SocialPublishReceipt = {
  target: SocialPublishTarget;
  status: "simulated" | "queued" | "skipped" | "published" | "failed";
  idempotencyKey: string;
  detail: string;
  recordedAt: string;
  payload?: Record<string, unknown>;
  externalPostId?: string;
  failureReason?: string;
};

export type ChannelReadyPayloads = {
  storefront: {
    stillUrl: string;
    motionUrl: string;
    caption: string;
    bookUrl: string;
  };
  google_business: {
    summary: string;
    callToAction: { actionType: "BOOK"; url: string };
    maxSummaryChars: 1500;
  };
  instagram: {
    imageUrl: string;
    caption: string;
    aspectRatio: "1:1" | "4:5";
    mimeType: "image/jpeg";
  };
  facebook: {
    imageUrl: string;
    caption: string;
    link?: string;
  };
};

export type SocialOAuthToken = {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: string;
  pageId?: string;
  igUserId?: string;
  gbpAccountId?: string;
  gbpLocationId?: string;
};

export type SocialOAuthTokenHook = {
  storeToken(
    shopId: string,
    target: SocialNetworkTarget,
    token: SocialOAuthToken,
  ): Promise<void> | void;
  readToken(shopId: string, target: SocialNetworkTarget): Promise<SocialOAuthToken | null> | SocialOAuthToken | null;
};

export interface SocialChannelAdapter {
  mode: "simulation" | "live";
  publish(intent: SocialPublishIntent): SocialPublishReceipt | Promise<SocialPublishReceipt>;
}

const LOCAL_STILL = /^\/(api\/shop-media\/|api\/hero\/|media\/)[A-Za-z0-9._/?=-]+$/;
const LOCAL_MOTION = /^\/(api\/hero-video\/|media\/)[A-Za-z0-9._/?=-]+\.(mp4|webm)(\?.*)?$/i;

export function isPublishStillUrl(value: string | null | undefined): boolean {
  const url = (value ?? "").trim();
  if (!url || url.includes("..") || /\s/.test(url)) return false;
  if (/^https:\/\//i.test(url) && !/^https:\/\/localhost\b/i.test(url)) return url.length <= 2000;
  return LOCAL_STILL.test(url.split("?")[0] ?? url);
}

export function isPublishMotionUrl(value: string | null | undefined): boolean {
  const url = (value ?? "").trim();
  if (!url || url.includes("..") || /\s/.test(url)) return false;
  if (/^https:\/\//i.test(url) && /\.(mp4|webm)(\?|$)/i.test(url)) return url.length <= 2000;
  return LOCAL_MOTION.test(url);
}

export function pacificPublishDay(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: AUTOPILOT_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function publishFingerprint(input: {
  shopId: string;
  target: SocialPublishTarget;
  stillUrl: string;
  motionUrl?: string;
  /** Ignored. Same still must not mint a new identity on a later calendar day. */
  day?: string;
}): string {
  const still = input.stillUrl.trim();
  const motion = (input.motionUrl ?? "").trim();
  const asset = assetPublishKey(input.shopId, still || motion);
  return [asset, input.target, motion && still !== motion ? motion : ""].filter(Boolean).join("|").slice(0, 400);
}

export function canPublishItem(
  ledger: readonly PublishLedgerEntry[],
  input: {
    shopId: string;
    target: SocialPublishTarget;
    fingerprint: string;
    day: string;
    perRunPosted: number;
    dailyCap?: number;
    perRunCap?: number;
  },
): { ok: true } | { ok: false; reason: "duplicate" | "daily_cap" | "run_cap" } {
  const dailyCap = input.dailyCap ?? AUTOPILOT_SOCIAL_DAILY_CAP;
  const perRunCap = input.perRunCap ?? AUTOPILOT_PUBLISH_PER_RUN_CAP;
  if (input.perRunPosted >= perRunCap) return { ok: false, reason: "run_cap" };
  if (ledger.some((row) => row.key === input.fingerprint)) return { ok: false, reason: "duplicate" };
  const today = ledger.filter((row) => row.shopId === input.shopId && row.day === input.day).length;
  if (today >= dailyCap) return { ok: false, reason: "daily_cap" };
  return { ok: true };
}

function cleanSlug(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

export type BuildPublishBundleInput = {
  shopId: string;
  slug: string;
  shopName: string;
  niche: string;
  city?: string;
  phone?: string;
  tagline?: string;
  stillUrl?: string | null;
  motionUrl?: string | null;
  origin?: string;
  now?: Date;
  targets?: SocialPublishTarget[];
  proofAtom?: string;
  recentCaptions?: string[];
  publishAttribution?: PublishAttributionInput;
};

export function buildTenantPublishBundle(input: BuildPublishBundleInput): TenantPublishBundle {
  const slug = cleanSlug(input.slug);
  const branding = assertValidBranding({
    shopName: input.shopName,
    phone: input.phone,
    tagline: input.tagline,
  });
  const stillUrl = isPublishStillUrl(input.stillUrl) ? String(input.stillUrl).trim() : "";
  const motionUrl = isPublishMotionUrl(input.motionUrl) ? String(input.motionUrl).trim() : "";
  const bookPath = `/${slug}/book`;
  const claimPath = `/t/${slug}`;
  const origin = (input.origin ?? "").replace(/\/$/, "");
  const attr = input.publishAttribution;
  const bookUrlRaw = origin && /^https:\/\//i.test(origin) ? `${origin}${bookPath}` : bookPath;
  const claimUrlRaw = origin && /^https:\/\//i.test(origin) ? `${origin}${claimPath}` : claimPath;
  const bookUrl = attr ? appendPublishAttributionToUrl(bookUrlRaw, attr) : bookUrlRaw;
  const claimUrl = attr ? appendPublishAttributionToUrl(claimUrlRaw, attr) : claimUrlRaw;
  const { tradeLabel } = tradeCopyForNiche(input.niche);
  const clip = composeAutopilotClip({
    loopUrl: motionUrl,
    shopName: input.shopName,
    city: input.city || "Your city",
    bookUrl,
    niche: input.niche,
    proofAtom: input.proofAtom,
  });
  const proof = composeProofCaption({
    shopName: input.shopName,
    city: input.city || "Your city",
    tradeLabel,
    proofAtom: (input.proofAtom ?? "").trim(),
    bookUrl,
  });
  const copy: TenantPublishCopy = {
    shopName: clip.overlay.shopName,
    tradeLabel,
    caption: proof.ok ? proof.caption : "",
    cta: clip.overlay.cta,
    bookUrl,
    claimUrl,
  };
  const asset: TenantPublishAsset = {
    stillUrl,
    motionUrl,
    kind: motionUrl ? "loop-video" : "image",
  };
  const targets = (input.targets?.length ? input.targets : [...SOCIAL_PUBLISH_TARGETS]).filter((target) =>
    (SOCIAL_PUBLISH_TARGETS as readonly string[]).includes(target),
  ) as SocialPublishTarget[];
  let rejectReason: string | undefined;
  if (!branding.ok) rejectReason = branding.reason;
  else if (!stillUrl && !motionUrl) rejectReason = "Need a validated still or motion asset before publish.";
  else if (!proof.ok) rejectReason = "queued_needs_copy";
  else if (proof.ok && captionHitsRecent(proof.caption, input.recentCaptions ?? [])) {
    rejectReason = "queued_needs_copy";
  }
  const approved = !rejectReason;
  const idempotencyKey = publishFingerprint({
    shopId: input.shopId,
    target: "web_storefront",
    stillUrl: stillUrl || motionUrl,
    motionUrl,
    day: pacificPublishDay(input.now),
  });
  return {
    shopId: input.shopId,
    slug,
    niche: input.niche,
    asset,
    copy,
    targets,
    idempotencyKey,
    approved,
    rejectReason,
  };
}

/** Web presence first: preview media only. Never overwrites unvalidated shop name/phone. */
export function applyWebPresencePreview(input: {
  branding: ShopBrandingSnapshot;
  currentPreview?: Partial<WebPresencePreview> | null;
  bundle: TenantPublishBundle;
}): { branding: ShopBrandingSnapshot; preview: WebPresencePreview } {
  const branding = { ...input.branding };
  const check = assertValidBranding(branding);
  if (!check.ok) {
    return {
      branding,
      preview: {
        stillUrl: input.currentPreview?.stillUrl ?? "",
        motionUrl: input.currentPreview?.motionUrl ?? "",
        caption: input.currentPreview?.caption ?? "",
        bookUrl: input.currentPreview?.bookUrl ?? "",
        applied: false,
        skippedReason: check.reason,
      },
    };
  }
  if (!input.bundle.approved) {
    return {
      branding,
      preview: {
        stillUrl: input.currentPreview?.stillUrl ?? "",
        motionUrl: input.currentPreview?.motionUrl ?? "",
        caption: input.currentPreview?.caption ?? "",
        bookUrl: input.currentPreview?.bookUrl ?? "",
        applied: false,
        skippedReason: input.bundle.rejectReason || "Bundle is not approved.",
      },
    };
  }
  return {
    branding,
    preview: {
      stillUrl: input.bundle.asset.stillUrl,
      motionUrl: input.bundle.asset.motionUrl,
      caption: input.bundle.copy.caption,
      bookUrl: input.bundle.copy.bookUrl,
      applied: true,
    },
  };
}

/** Writes preview into trade_profile.shopConfig without touching shop name/phone. */
export function mergeAutopilotWebPreview(
  tradeProfile: Record<string, unknown>,
  preview: WebPresencePreview,
): Record<string, unknown> {
  const shopConfig =
    tradeProfile.shopConfig && typeof tradeProfile.shopConfig === "object" && !Array.isArray(tradeProfile.shopConfig)
      ? { ...(tradeProfile.shopConfig as Record<string, unknown>) }
      : {};
  shopConfig.autopilotWebPreview = preview;
  return { ...tradeProfile, shopConfig };
}

function absoluteHttpsBookUrl(bookUrl: string, claimUrl: string): string {
  const book = bookUrl.trim();
  if (/^https:\/\//i.test(book)) return book;
  const claim = claimUrl.trim();
  if (/^https:\/\//i.test(claim)) return `${claim.replace(/\/$/, "")}${book.startsWith("/") ? book : `/${book}`}`;
  return book || claim;
}

/** Channel-ready payloads for storefront, GBP, Instagram, and Facebook. */
export function buildChannelReadyPayloads(input: {
  stillUrl: string;
  motionUrl?: string;
  caption: string;
  bookUrl: string;
  claimUrl?: string;
  origin?: string;
}): ChannelReadyPayloads {
  const still = (input.stillUrl || "").trim();
  const motion = (input.motionUrl || "").trim();
  const claim = (input.claimUrl || input.bookUrl).trim();
  const bookAbsolute = absoluteHttpsBookUrl(input.bookUrl, claim);
  const publicStill =
    /^https:\/\//i.test(still) || still.startsWith("/")
      ? still
      : still && input.origin
        ? `${input.origin.replace(/\/$/, "")}${still.startsWith("/") ? still : `/${still}`}`
        : still;
  const socialCaption = stripUrlsAndPhones(input.caption);
  return {
    storefront: {
      stillUrl: still,
      motionUrl: motion,
      caption: socialCaption,
      bookUrl: input.bookUrl,
    },
    google_business: {
      summary: gbpSafeSummary(socialCaption),
      callToAction: { actionType: "BOOK", url: bookAbsolute },
      maxSummaryChars: 1500,
    },
    instagram: {
      imageUrl: publicStill,
      caption: socialCaption.slice(0, 2200),
      aspectRatio: "1:1",
      mimeType: "image/jpeg",
    },
    facebook: {
      imageUrl: publicStill,
      caption: socialCaption.slice(0, 5000),
      link: /^https:\/\//i.test(bookAbsolute) ? bookAbsolute : undefined,
    },
  };
}

export function socialIntentPayload(bundle: TenantPublishBundle, target: SocialPublishTarget): Record<string, unknown> {
  const payloads = buildChannelReadyPayloads({
    stillUrl: bundle.asset.stillUrl,
    motionUrl: bundle.asset.motionUrl,
    caption: bundle.copy.caption,
    bookUrl: bundle.copy.bookUrl,
    claimUrl: bundle.copy.claimUrl,
  });
  if (target === "web_storefront") return payloads.storefront;
  if (target === "facebook") return { channel: "facebook", ...payloads.facebook };
  if (target === "instagram") return { channel: "instagram", ...payloads.instagram };
  return { channel: "google_business", ...payloads.google_business };
}

export function calendarPublishIdempotencyKey(shopId: string, postDate: string, channel: string): string {
  const day = (postDate || "").trim().slice(0, 10);
  const target = channel.trim().toLowerCase();
  return `${shopId.trim()}:${day}:${target}`.slice(0, 160);
}

export function publishIdempotencyKeyForTarget(
  shopId: string,
  postDateLocal: string | undefined,
  target: SocialPublishTarget,
  fallback: { stillUrl: string; motionUrl?: string },
): string {
  if (postDateLocal?.trim()) {
    const channel = target === "web_storefront" ? "storefront" : target;
    return calendarPublishIdempotencyKey(shopId, postDateLocal, channel);
  }
  return publishFingerprint({
    shopId,
    target,
    stillUrl: fallback.stillUrl || fallback.motionUrl || "",
    motionUrl: fallback.motionUrl,
  });
}

export function createMemoryOAuthStore(): SocialOAuthTokenHook & { records: Map<string, SocialOAuthToken> } {
  const records = new Map<string, SocialOAuthToken>();
  return {
    records,
    storeToken(shopId, target, token) {
      records.set(`${shopId}:${target}`, { ...token });
    },
    readToken(shopId, target) {
      return records.get(`${shopId}:${target}`) ?? null;
    },
  };
}

export function createSimulationSocialAdapter(log: SocialPublishReceipt[] = []): SocialChannelAdapter & {
  log: SocialPublishReceipt[];
} {
  return {
    mode: "simulation",
    log,
    publish(intent) {
      const receipt: SocialPublishReceipt = {
        target: intent.target,
        status: "simulated",
        idempotencyKey: intent.bundle.idempotencyKey,
        detail: `Simulation recorded ${intent.target} for ${intent.bundle.slug}. No external API called.`,
        recordedAt: new Date().toISOString(),
        payload: intent.payload,
      };
      log.push(receipt);
      return receipt;
    },
  };
}

export function livePublishCounted(receipts: readonly SocialPublishReceipt[], adapterMode: "simulation" | "live"): boolean {
  if (adapterMode === "simulation") return false;
  return receipts.some((row) => row.status === "published");
}

/** Live Meta Graph + GBP via OAuth token hook. Requires SOCIAL_PUBLISH_MODE=live for network calls. */
export function createLiveSocialAdapterStub(oauth: SocialOAuthTokenHook): SocialChannelAdapter {
  return {
    mode: "live",
    async publish(intent) {
      if (intent.target === "web_storefront") {
        return {
          target: intent.target,
          status: "queued",
          idempotencyKey: intent.bundle.idempotencyKey,
          detail: "Web presence is applied in-app; no OAuth required.",
          recordedAt: new Date().toISOString(),
          payload: intent.payload,
        };
      }
      const target = intent.target as SocialNetworkTarget;
      const token = (await Promise.resolve(oauth.readToken(intent.bundle.shopId, target))) as SocialOAuthToken | null;
      if (!token?.accessToken) {
        return {
          target: intent.target,
          status: "skipped",
          idempotencyKey: intent.bundle.idempotencyKey,
          detail: "OAuth token store is wired. Connect the channel before live publish.",
          recordedAt: new Date().toISOString(),
        };
      }
      const { parseSocialPublishMode } = await import("./social-publish-mode.ts");
      const socialMode = parseSocialPublishMode(
        typeof process !== "undefined" ? process.env?.SOCIAL_PUBLISH_MODE : undefined,
      );
      if (socialMode !== "live") {
        return {
          target: intent.target,
          status: "skipped",
          idempotencyKey: intent.bundle.idempotencyKey,
          detail: "SOCIAL_PUBLISH_MODE is not live — simulation remains the safe default.",
          recordedAt: new Date().toISOString(),
        };
      }
      const payload = intent.payload as {
        imageUrl?: string;
        caption?: string;
        link?: string;
        summary?: string;
      };
      const imageUrl = String(payload.imageUrl ?? intent.bundle.asset.stillUrl ?? "").trim();
      const caption = String(payload.caption ?? intent.bundle.copy.caption ?? "").trim();
      const storefrontUrl = intent.bundle.copy.claimUrl || intent.bundle.copy.bookUrl;
      try {
        const { publishAutopilotSocialIntent } = await import("./social-graph-live.ts");
        const externalPostId = await publishAutopilotSocialIntent({
          shopId: intent.bundle.shopId,
          target: intent.target as "facebook" | "instagram" | "google_business",
          caption,
          imageUrl,
          storefrontUrl,
          pageId: token.pageId,
          igUserId: token.igUserId,
          gbpAccountId: token.gbpAccountId,
          gbpLocationId: token.gbpLocationId,
          accessToken: token.accessToken,
        });
        return {
          target: intent.target,
          status: "published",
          idempotencyKey: intent.bundle.idempotencyKey,
          detail: `Published to ${intent.target}.`,
          recordedAt: new Date().toISOString(),
          payload: intent.payload,
          externalPostId,
        };
      } catch (err) {
        const failureReason = err instanceof Error ? err.message.slice(0, 240) : "Live publish failed";
        return {
          target: intent.target,
          status: "failed",
          idempotencyKey: intent.bundle.idempotencyKey,
          detail: failureReason,
          failureReason,
          recordedAt: new Date().toISOString(),
        };
      }
    },
  };
}

/** Active shop_social_accounts only. Caller supplies the Graph/GBP post. */
export function createLiveSocialAdapter(input: {
  activeTargets: ReadonlySet<string>;
  post: (intent: SocialPublishIntent) => Promise<SocialPublishReceipt>;
}): SocialChannelAdapter {
  return {
    mode: "live",
    async publish(intent) {
      if (intent.target === "web_storefront") {
        return {
          target: intent.target,
          status: "queued",
          idempotencyKey: intent.bundle.idempotencyKey,
          detail: "Web presence is applied in-app; no OAuth required.",
          recordedAt: new Date().toISOString(),
          payload: intent.payload,
        };
      }
      if (intent.target === "instagram") {
        const imageUrl = String(intent.payload.imageUrl ?? intent.bundle.asset.stillUrl ?? "");
        if (!/^https:\/\//i.test(imageUrl)) {
          return {
            target: intent.target,
            status: "skipped",
            idempotencyKey: intent.bundle.idempotencyKey,
            detail: "Instagram needs a public HTTPS image URL.",
            recordedAt: new Date().toISOString(),
          };
        }
      }
      if (!input.activeTargets.has(intent.target) && !input.activeTargets.has(intent.target === "google_business" ? "gbp" : intent.target)) {
        return {
          target: intent.target,
          status: "skipped",
          idempotencyKey: intent.bundle.idempotencyKey,
          detail: "No active social account for this channel.",
          recordedAt: new Date().toISOString(),
        };
      }
      return input.post(intent);
    },
  };
}

export async function runPublishPlan(input: {
  bundle: TenantPublishBundle;
  adapter: SocialChannelAdapter;
  ledger?: PublishLedgerEntry[];
  branding: ShopBrandingSnapshot;
  now?: Date;
  /** Local `YYYY-MM-DD` for calendar idempotency (`shopId:postDate:channel`). */
  postDateLocal?: string;
  /** Target channels the tenant actually connected for Autopilot. */
  connectedChannels?: ReadonlySet<SocialPublishTarget>;
}): Promise<{
  web: ReturnType<typeof applyWebPresencePreview>;
  receipts: SocialPublishReceipt[];
  ledger: PublishLedgerEntry[];
}> {
  const day = pacificPublishDay(input.now);
  const ledger = [...(input.ledger ?? [])];
  const web = applyWebPresencePreview({ branding: input.branding, bundle: input.bundle });
  const receipts: SocialPublishReceipt[] = [];
  if (!input.bundle.approved) {
    return { web, receipts, ledger };
  }
  let perRunPosted = 0;
  for (const target of input.bundle.targets) {
    if (input.connectedChannels && target !== "web_storefront" && !input.connectedChannels.has(target)) {
      receipts.push({
        target,
        status: "skipped",
        idempotencyKey: publishIdempotencyKeyForTarget(input.bundle.shopId, input.postDateLocal, target, {
          stillUrl: input.bundle.asset.stillUrl,
          motionUrl: input.bundle.asset.motionUrl,
        }),
        detail: "Channel is not in connected_channels for this tenant.",
        recordedAt: new Date().toISOString(),
      });
      continue;
    }
    const fingerprint = publishIdempotencyKeyForTarget(input.bundle.shopId, input.postDateLocal, target, {
      stillUrl: input.bundle.asset.stillUrl,
      motionUrl: input.bundle.asset.motionUrl,
    });
    const gate = canPublishItem(ledger, {
      shopId: input.bundle.shopId,
      target,
      fingerprint,
      day,
      perRunPosted,
    });
    if (!gate.ok) {
      receipts.push({
        target,
        status: "skipped",
        idempotencyKey: fingerprint,
        detail: gate.reason === "duplicate" ? "Already posted this item." : `Publish ${gate.reason} reached.`,
        recordedAt: new Date().toISOString(),
      });
      continue;
    }
    if (target === "web_storefront" && !web.preview.applied) {
      receipts.push({
        target,
        status: "skipped",
        idempotencyKey: fingerprint,
        detail: web.preview.skippedReason || "Web preview was not applied.",
        recordedAt: new Date().toISOString(),
      });
      continue;
    }
    const receipt = await Promise.resolve(
      input.adapter.publish({
        target,
        bundle: { ...input.bundle, idempotencyKey: fingerprint },
        payload: socialIntentPayload(input.bundle, target),
      }),
    );
    receipts.push(receipt);
    ledger.push({
      key: fingerprint,
      shopId: input.bundle.shopId,
      target,
      day,
      status: receipt.status,
    });
    perRunPosted += 1;
  }
  return { web, receipts, ledger };
}
