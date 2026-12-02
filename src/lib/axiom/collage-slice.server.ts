/**
 * Programmatic 4x4 collage slicing (runtime counterpart of scripts/slice-niche-sheet.ts).
 * Crops one exact grid cell with the same edge math (`sheetTileBounds`), so a runtime
 * tile is pixel-identical to the CLI-sliced file.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { sheetTileBounds, sheetTileById, type NicheSheet, type SheetTile, type TileBounds } from "../../config/niche-sheets.ts";

export type SlicedTile = { tileId: string; bytes: Buffer; bounds: TileBounds; width: number; height: number };

/** Crop one cell out of the sheet's bytes. Bounds come from the image's real size. */
export async function cropSheetTile(
  sheetBytes: Buffer,
  sheet: Pick<NicheSheet, "rows" | "cols">,
  tile: Pick<SheetTile, "id" | "row" | "col">,
  quality = 90,
): Promise<SlicedTile> {
  const meta = await sharp(sheetBytes).metadata();
  const width = meta.width ?? 0;
  const height = meta.height ?? 0;
  if (!width || !height) throw new Error(`${tile.id}: unreadable sheet image`);
  const bounds = sheetTileBounds(sheet, width, height, tile.row, tile.col);
  const bytes = await sharp(sheetBytes).extract(bounds).webp({ quality }).toBuffer();
  return { tileId: tile.id, bytes, bounds, width: bounds.width, height: bounds.height };
}

/** Sheet bytes: bundled public file first, then the deployed origin (Vercel functions may not ship /public). */
export async function loadSheetBytes(
  sheet: Pick<NicheSheet, "src">,
  opts: { publicDir?: string; origin?: string; fetcher?: typeof fetch } = {},
): Promise<Buffer> {
  const publicDir = opts.publicDir ?? path.join(process.cwd(), "public");
  try {
    return await readFile(path.join(publicDir, sheet.src.replace(/^\//, "")));
  } catch {
    if (!opts.origin) throw new Error(`Sheet ${sheet.src} not found locally and no origin to fetch from`);
    const res = await (opts.fetcher ?? fetch)(`${opts.origin.replace(/\/$/, "")}${sheet.src}`, {
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`Sheet ${sheet.src} fetch failed: ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  }
}

const cache = new Map<string, Promise<SlicedTile>>();
const CACHE_LIMIT = 64;

/** Slice a tile by id, memoized per server instance. */
export function sliceTileById(tileId: string, opts: { publicDir?: string; origin?: string; fetcher?: typeof fetch } = {}): Promise<SlicedTile> {
  const hit = sheetTileById(tileId);
  if (!hit) return Promise.reject(new RangeError(`Unknown collage tile ${tileId}`));
  const cached = cache.get(tileId);
  if (cached) return cached;
  const job = loadSheetBytes(hit.sheet, opts).then((bytes) => cropSheetTile(bytes, hit.sheet, hit.tile));
  job.catch(() => cache.delete(tileId));
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value as string);
  cache.set(tileId, job);
  return job;
}
