/**
 * Social / collage funnel query params → storefront booking intake (pure).
 */

import type { ServiceItem } from "@/lib/schemas/tenant";
import type { SheetTileCategory } from "../../config/niche-sheets.ts";
import { collageServiceHintFromTile, resolveCollageBookHref, tileFromSheet } from "./collage-studio.ts";

const CLIP = (value: unknown, max: number): string =>
  String(value ?? "")
    .trim()
    .slice(0, max);

export type StorefrontAttribution = {
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  tileId: string;
  collageHash: string;
  postId: string;
  service: string;
  bookHref: string;
  tenantSlug: string;
  situationTag: string;
  channel: string;
  campaignId: string;
};

export const STOREFRONT_ATTRIBUTION_KEYS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "tile_id",
  "collage_hash",
  "post_id",
  "service",
  "book",
  "tenant_slug",
  "situation_tag",
  "situation",
  "channel",
  "campaign_id",
] as const;

export function parseStorefrontAttribution(
  source: Record<string, string | string[] | undefined>,
  slug: string,
): StorefrontAttribution {
  const first = (key: string) => CLIP(Array.isArray(source[key]) ? source[key]?.[0] : source[key], 120);
  const tenantSlug = first("tenant_slug") || slug;
  const situationTag = first("situation_tag") || first("situation");
  const campaignId = first("campaign_id") || first("utm_campaign");
  return {
    utmSource: first("utm_source"),
    utmMedium: first("utm_medium"),
    utmCampaign: first("utm_campaign"),
    tileId: first("tile_id"),
    collageHash: first("collage_hash"),
    postId: first("post_id"),
    service: first("service"),
    bookHref: resolveCollageBookHref(slug, first("book") || null),
    tenantSlug,
    situationTag,
    channel: first("channel"),
    campaignId,
  };
}

export function storefrontAttributionIsEmpty(attr: StorefrontAttribution): boolean {
  return !(
    attr.utmSource ||
    attr.utmMedium ||
    attr.utmCampaign ||
    attr.tileId ||
    attr.collageHash ||
    attr.postId ||
    attr.service ||
    attr.tenantSlug ||
    attr.situationTag ||
    attr.channel ||
    attr.campaignId
  );
}

/** Persist inside `consumer_leads.contact_meta.answers`. */
export function storefrontAttributionToIntakeAnswers(attr: StorefrontAttribution): Record<string, string> {
  const out: Record<string, string> = {};
  if (attr.utmSource) out.utm_source = attr.utmSource;
  if (attr.utmMedium) out.utm_medium = attr.utmMedium;
  if (attr.utmCampaign) out.utm_campaign = attr.utmCampaign;
  if (attr.tileId) out.tile_id = attr.tileId;
  if (attr.collageHash) out.collage_hash = attr.collageHash;
  if (attr.postId) out.post_id = attr.postId;
  if (attr.service) out.service = attr.service;
  if (attr.bookHref) out.funnel_book_href = attr.bookHref;
  if (attr.tenantSlug) out.tenant_slug = attr.tenantSlug;
  if (attr.situationTag) out.situation_tag = attr.situationTag;
  if (attr.channel) out.channel = attr.channel;
  if (attr.campaignId) out.campaign_id = attr.campaignId;
  return out;
}

export type MicroCommitAttributionBody = {
  attribution?: Record<string, string>;
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  tile_id?: string;
  collage_hash?: string;
  post_id?: string;
  service?: string;
  serviceId?: string;
};

/** Same merge rules as POST /api/leads/micro-commit (pure, testable). */
export function buildMicroCommitAttributionAnswers(body: MicroCommitAttributionBody): Record<string, string> {
  const attributionFromBody = body.attribution ?? {};
  const attributionAnswers = storefrontAttributionToIntakeAnswers({
    utmSource: body.utm_source ?? attributionFromBody.utm_source ?? "",
    utmMedium: body.utm_medium ?? attributionFromBody.utm_medium ?? "",
    utmCampaign: body.utm_campaign ?? attributionFromBody.utm_campaign ?? "",
    tileId: body.tile_id ?? attributionFromBody.tile_id ?? "",
    collageHash: body.collage_hash ?? attributionFromBody.collage_hash ?? "",
    postId: body.post_id ?? attributionFromBody.post_id ?? "",
    service: body.service ?? attributionFromBody.service ?? "",
    bookHref: attributionFromBody.funnel_book_href ?? "",
    tenantSlug: attributionFromBody.tenant_slug ?? "",
    situationTag: attributionFromBody.situation_tag ?? "",
    channel: attributionFromBody.channel ?? "",
    campaignId: attributionFromBody.campaign_id ?? "",
  });
  const serviceId = (body.serviceId ?? attributionFromBody.service_id ?? "").trim().slice(0, 80);
  if (serviceId) attributionAnswers.service_id = serviceId;
  return attributionAnswers;
}

export type PublishAttributionInput = {
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  tileId?: string;
  collageHash?: string;
  postId?: string;
  service?: string;
  tenantSlug?: string;
  situationTag?: string;
  channel?: string;
  campaignId?: string;
};

/** Append tracking query params to a tenant storefront or book URL without dropping existing params. */
export function appendPublishAttributionToUrl(pathOrUrl: string, input: PublishAttributionInput): string {
  const raw = pathOrUrl.trim();
  if (!raw) return raw;
  const absolute = /^https?:\/\//i.test(raw);
  const url = absolute
    ? new URL(raw)
    : new URL(raw.startsWith("/") ? raw : `/${raw}`, "https://www.rankbotapp.com/");
  const set = (key: string, value: string | undefined) => {
    const clean = CLIP(value, 120);
    if (clean) url.searchParams.set(key, clean);
  };
  set("utm_source", input.utmSource);
  set("utm_medium", input.utmMedium);
  set("utm_campaign", input.utmCampaign);
  set("tile_id", input.tileId);
  set("collage_hash", input.collageHash);
  set("post_id", input.postId);
  set("service", input.service);
  set("tenant_slug", input.tenantSlug);
  set("situation_tag", input.situationTag);
  set("channel", input.channel);
  set("campaign_id", input.campaignId);
  return absolute ? url.toString() : `${url.pathname}${url.search}`;
}

function serviceMatchesHint(service: ServiceItem, hint: string): boolean {
  const needle = hint.toLowerCase().replace(/\s+/g, " ").trim();
  if (!needle) return false;
  if (service.id.toLowerCase() === needle) return true;
  if (service.title.toLowerCase() === needle) return true;
  if (service.title.toLowerCase().includes(needle)) return true;
  if (needle.includes(service.title.toLowerCase())) return true;
  return false;
}

const TILE_CATEGORY_HINTS: Partial<Record<SheetTileCategory, string[]>> = {
  emergency: ["emergency", "dispatch", "urgent"],
  maintenance: ["maintenance", "drain", "water heater", "repair"],
  seasonal: ["seasonal", "winter", "freeze", "pipe"],
  diagnostic: ["diagnostic", "inspection", "troubleshoot"],
  before_after: ["remodel", "installation", "replace"],
  equipment: ["water heater", "panel", "furnace", "unit"],
  booking: ["book", "schedule", "service call"],
};

function tileCategoryHint(tileId: string, utmCampaign: string): string {
  if (!tileId) return "";
  const sheetId = utmCampaign || tileId.split("_")[0] || "";
  return collageServiceHintFromTile(sheetId, tileId);
}

function serviceHintsFromAttribution(
  attr: Pick<StorefrontAttribution, "service" | "tileId" | "utmCampaign">,
): string[] {
  const hints: string[] = [];
  const direct = attr.service.trim();
  if (direct) hints.push(direct);
  const fromTile = tileCategoryHint(attr.tileId, attr.utmCampaign);
  if (fromTile) hints.push(fromTile);
  if (attr.tileId) {
    const sheetId = attr.utmCampaign || attr.tileId.split("_")[0] || "";
    const tile = tileFromSheet(sheetId, attr.tileId);
    if (tile?.category) {
      for (const alias of TILE_CATEGORY_HINTS[tile.category] ?? []) {
        hints.push(alias);
      }
      hints.push(tile.category.replace(/_/g, " "));
    }
  }
  return [...new Set(hints.map((h) => h.trim()).filter(Boolean))];
}

/** Pick a service chip id from `service` query or collage tile category. */
export function resolveServiceIdFromAttribution(
  services: ServiceItem[],
  attr: Pick<StorefrontAttribution, "service" | "tileId" | "utmCampaign">,
): string | null {
  const hints = serviceHintsFromAttribution(attr);
  if (hints.length === 0) return null;
  for (const hint of hints) {
    const emergency = /emergency|urgent|asap|24/i.test(hint);
    if (emergency) {
      const emergencySvc = services.find((row) => row.isEmergencyEligible);
      if (emergencySvc) return emergencySvc.id;
    }
    for (const service of services) {
      if (serviceMatchesHint(service, hint)) return service.id;
    }
  }
  return null;
}