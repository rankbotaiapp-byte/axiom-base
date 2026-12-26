/**
 * Autopilot Collage Studio — pure library, funnel URLs, and caption helpers.
 */

import { ALL_SHEETS, sheetTileUrl, type NicheSheet } from "../../config/niche-sheets.ts";
import type { CollageSheetId } from "./area-intelligence.ts";
import { sourceVideoHash } from "./parts-digest.ts";

export const COLLAGE_STUDIO_SHEET_ORDER: readonly CollageSheetId[] = [
  "plumbing",
  "plumbing2",
  "plumbing3",
  "electrical",
  "electrical2",
  "hvac",
  "hvac2",
  "auto_repair",
  "auto_repair2",
  "fishing_guide",
  "fishing_guide2",
  "hunting_guide",
  "hunting_guide2",
  "barber",
  "barber2",
  "tattoo",
  "tattoo_seasonal",
];

export const AXIOM_WEB_PRESENCE_ORIGIN = "https://www.rankbotapp.com";

export type CollageStudioTile = {
  id: string;
  sheetId: string;
  niche: string;
  category: string;
  stillUrl: string;
  row: number;
  col: number;
};

export type CollageStudioSheetView = {
  id: string;
  niche: string;
  title: string;
  tileCount: number;
  tiles: CollageStudioTile[];
};

export type CollageFunnelTarget =
  | { kind: "web_presence"; label: string }
  | { kind: "tenant"; slug: string; label: string };

export function collageSheetsInLibrary(): CollageStudioSheetView[] {
  const order = new Map(COLLAGE_STUDIO_SHEET_ORDER.map((id, index) => [id, index]));
  const sheets = [...ALL_SHEETS].sort((a, b) => (order.get(a.id as CollageSheetId) ?? 99) - (order.get(b.id as CollageSheetId) ?? 99));
  return sheets.map((sheet) => sheetToView(sheet));
}

function sheetToView(sheet: NicheSheet): CollageStudioSheetView {
  const tiles: CollageStudioTile[] = sheet.tiles.map((cell) => ({
    id: cell.id,
    sheetId: sheet.id,
    niche: sheet.niche,
    category: cell.category,
    stillUrl: sheetTileUrl(cell, sheet.niche),
    row: cell.row,
    col: cell.col,
  }));
  return {
    id: sheet.id,
    niche: sheet.niche,
    title: sheet.basename || sheet.id,
    tileCount: tiles.length,
    tiles,
  };
}

export function collagePostHash(parts: {
  shopId: string;
  niche: string;
  sheetId: string;
  tileId: string;
  postDateLocal: string;
  theme: string;
}): string {
  return sourceVideoHash([
    parts.shopId,
    parts.niche,
    parts.sheetId,
    parts.tileId,
    parts.postDateLocal,
    parts.theme,
    "collage_studio",
  ]);
}

/** Funnel link with tile + UTM attribution (crop still is the sheet JPEG region). */
export function collageFunnelUrl(
  origin: string,
  input: {
    target: CollageFunnelTarget;
    tileId: string;
    sheetId: string;
    postHash: string;
    bookPath?: string;
    service?: string;
    postId?: string;
  },
): string {
  const base = (origin || AXIOM_WEB_PRESENCE_ORIGIN).replace(/\/$/, "");
  let path = "/";
  if (input.target.kind === "tenant") {
    path = `/t/${input.target.slug.replace(/^\/+/, "")}`;
  }
  const url = new URL(path, `${base}/`);
  url.searchParams.set("utm_source", "collage_autopilot");
  url.searchParams.set("utm_medium", "social");
  url.searchParams.set("utm_campaign", input.sheetId);
  url.searchParams.set("tile_id", input.tileId);
  url.searchParams.set("collage_hash", input.postHash);
  if (input.bookPath) {
    url.searchParams.set("book", input.bookPath.replace(/^\//, ""));
  }
  const service = (input.service ?? "").trim().slice(0, 80);
  if (service) url.searchParams.set("service", service);
  const postId = (input.postId ?? "").trim().slice(0, 80);
  if (postId) url.searchParams.set("post_id", postId);
  return url.toString();
}

/**
 * Tenant marketing lives at `/t/{slug}`; booking calendar is `/[shopSlug]/book`
 * (see `src/app/[shopSlug]` + `TradeShowcasePage` `bookHref`).
 */
export function tenantBookingPath(slug: string): string {
  const cleanSlug = slug.replace(/^\/+|\/+$/g, "").replace(/^t\//, "");
  return `/${cleanSlug}/book`;
}

/** `book` query from collage links — never `/t/{slug}/t/{slug}/book`. */
export function resolveCollageBookHref(slug: string, bookParam: string | null | undefined): string {
  const cleanSlug = slug.replace(/^\/+|\/+$/g, "").replace(/^t\//, "");
  const raw = (bookParam ?? "").trim().replace(/^\/+/, "");
  if (!raw) return tenantBookingPath(cleanSlug);
  const stripped = raw.replace(/^t\//, "");
  if (stripped === `${cleanSlug}/book` || stripped.endsWith(`/${cleanSlug}/book`)) {
    return `/${stripped}`;
  }
  if (stripped.includes("/")) {
    const parts = stripped.split("/").filter(Boolean);
    if (parts[parts.length - 1] === "book") return `/${stripped}`;
    return tenantBookingPath(cleanSlug);
  }
  if (stripped === "book") return tenantBookingPath(cleanSlug);
  return `/${cleanSlug}/${stripped}`;
}

export function collageAttributionFromFunnelUrl(funnelUrl: string): {
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  tileId: string;
  collageHash: string;
  postId: string;
  service: string;
  bookHref: string;
} {
  const url = new URL(funnelUrl);
  const slug = url.pathname.replace(/^\/t\//, "").replace(/\/$/, "");
  return {
    utmSource: url.searchParams.get("utm_source") ?? "",
    utmMedium: url.searchParams.get("utm_medium") ?? "",
    utmCampaign: url.searchParams.get("utm_campaign") ?? "",
    tileId: url.searchParams.get("tile_id") ?? "",
    collageHash: url.searchParams.get("collage_hash") ?? "",
    postId: url.searchParams.get("post_id") ?? "",
    service: url.searchParams.get("service") ?? "",
    bookHref: resolveCollageBookHref(slug, url.searchParams.get("book")),
  };
}

/** Maps collage funnel query → intake `answers` persisted inside consumer_leads.contact_meta. */
export function collageAttributionToIntakeAnswers(attribution: {
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  tileId: string;
  collageHash: string;
  postId?: string;
  service?: string;
  bookHref: string;
}): Record<string, string> {
  const out: Record<string, string> = {};
  if (attribution.utmSource) out.utm_source = attribution.utmSource;
  if (attribution.utmMedium) out.utm_medium = attribution.utmMedium;
  if (attribution.utmCampaign) out.utm_campaign = attribution.utmCampaign;
  if (attribution.tileId) out.tile_id = attribution.tileId;
  if (attribution.collageHash) out.collage_hash = attribution.collageHash;
  const postId = (attribution.postId ?? "").trim();
  const service = (attribution.service ?? "").trim();
  if (postId) out.post_id = postId;
  if (service) out.service = service;
  if (attribution.bookHref) out.funnel_book_href = attribution.bookHref;
  return out;
}

export const FUNNEL_CAPTION_MAX_CHARS = 420;

const PHONE_IN_CAPTION_RE = /(?:\+?1[-.\s]?)?(?:\(?\d{3}\)?[-.\s]?)?\d{3}[-.\s]?\d{4}/g;

/**
 * Keep the attributed URL intact (incl. collage_hash) when trimming to platform limits.
 * Drops trailing phone duplicates when both phone and URL are present.
 */
export function linkSafeSocialCaption(body: string, link: string, max = FUNNEL_CAPTION_MAX_CHARS): string {
  let base = body.replace(/\s+/g, " ").trim();
  const url = link.trim();
  if (!url) return base.slice(0, max);
  const combined = `${base} ${url}`.trim();
  if (combined.length <= max) return combined;
  if (PHONE_IN_CAPTION_RE.test(base) && /https?:\/\//i.test(url)) {
    base = base.replace(PHONE_IN_CAPTION_RE, " ").replace(/\s+/g, " ").trim();
    const retry = `${base} ${url}`.trim();
    if (retry.length <= max) return retry;
  }
  const room = Math.max(0, max - url.length - 1);
  if (room < 16) return url.slice(0, max);
  return `${base.slice(0, room).trim()} ${url}`;
}

export function appendFunnelLinkToCaption(caption: string, funnelUrl: string): string {
  return linkSafeSocialCaption(caption, funnelUrl, FUNNEL_CAPTION_MAX_CHARS);
}

/** Map collage tile copy → `?service=` hint for storefront booking pre-select. */
export function collageServiceHintFromTile(sheetId: string, tileId: string): string {
  if (!tileId) return "";
  const resolvedSheet = sheetId || tileId.split("_")[0] || "";
  const sheet = ALL_SHEETS.find((row) => row.id === resolvedSheet);
  const found = sheet?.tiles.find((cell) => cell.id === tileId);
  if (!found) return tileFromSheet(resolvedSheet, tileId)?.category.replace(/_/g, " ") ?? "";
  const headline = found.defaultHeadline.trim();
  if (headline.length >= 4) return headline.toLowerCase().replace(/\s+/g, " ").slice(0, 80);
  const prompt = found.promptContext.trim();
  if (prompt.length >= 4) return prompt.split(/[.—]/)[0]?.trim().toLowerCase().slice(0, 80) ?? "";
  return found.category.replace(/_/g, " ");
}

export function tileFromSheet(sheetId: string, tileId: string): CollageStudioTile | null {
  const sheet = ALL_SHEETS.find((row) => row.id === sheetId);
  if (!sheet) return null;
  const found = sheet.tiles.find((cell) => cell.id === tileId);
  if (!found) return null;
  return {
    id: found.id,
    sheetId: sheet.id,
    niche: sheet.niche,
    category: found.category,
    stillUrl: sheetTileUrl(found, sheet.niche),
    row: found.row,
    col: found.col,
  };
}