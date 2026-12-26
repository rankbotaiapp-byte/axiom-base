/**
 * Social / collage funnel query params → storefront booking intake (pure).
 */

import type { ServiceItem } from "@/lib/schemas/tenant";
import { resolveCollageBookHref, tileFromSheet } from "./collage-studio.ts";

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
] as const;

export function parseStorefrontAttribution(
  source: Record<string, string | string[] | undefined>,
  slug: string,
): StorefrontAttribution {
  const first = (key: string) => CLIP(Array.isArray(source[key]) ? source[key]?.[0] : source[key], 120);
  return {
    utmSource: first("utm_source"),
    utmMedium: first("utm_medium"),
    utmCampaign: first("utm_campaign"),
    tileId: first("tile_id"),
    collageHash: first("collage_hash"),
    postId: first("post_id"),
    service: first("service"),
    bookHref: resolveCollageBookHref(slug, first("book") || null),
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
    attr.service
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
  return out;
}

export type PublishAttributionInput = {
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  tileId?: string;
  collageHash?: string;
  postId?: string;
  service?: string;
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

function tileCategoryHint(tileId: string, utmCampaign: string): string {
  if (!tileId) return "";
  const sheetId = utmCampaign || tileId.split("_")[0] || "";
  const tile = tileFromSheet(sheetId, tileId);
  return tile?.category?.replace(/_/g, " ") ?? "";
}

/** Pick a service chip id from `service` query or collage tile category. */
export function resolveServiceIdFromAttribution(
  services: ServiceItem[],
  attr: Pick<StorefrontAttribution, "service" | "tileId" | "utmCampaign">,
): string | null {
  const hint = attr.service || tileCategoryHint(attr.tileId, attr.utmCampaign);
  if (!hint) return null;
  const emergency = /emergency|urgent|asap|24/i.test(hint);
  if (emergency) {
    const emergencySvc = services.find((row) => row.isEmergencyEligible);
    if (emergencySvc) return emergencySvc.id;
  }
  for (const service of services) {
    if (serviceMatchesHint(service, hint)) return service.id;
  }
  return null;
}