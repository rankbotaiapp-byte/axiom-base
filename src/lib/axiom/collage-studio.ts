/**
 * Autopilot Collage Studio — pure library, funnel URLs, and caption helpers.
 */

import { ALL_SHEETS, sheetTileUrl, type NicheSheet } from "../../config/niche-sheets.ts";
import type { CollageSheetId } from "./area-intelligence.ts";
import { sourceVideoHash } from "./demand-radar.ts";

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
  return url.toString();
}

export function appendFunnelLinkToCaption(caption: string, funnelUrl: string): string {
  const base = caption.replace(/\s+/g, " ").trim();
  const link = funnelUrl.trim();
  if (!link) return base.slice(0, 420);
  const combined = `${base} ${link}`.trim();
  return combined.slice(0, 420);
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