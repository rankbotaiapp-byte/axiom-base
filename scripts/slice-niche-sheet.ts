/**
 * Slice niche grid sheets (public/media/sheets/<basename>.{webp,png}) into exact tiles
 * at public/media/sheets/<niche>/<tileId>.webp.
 *
 *   npx tsx scripts/slice-niche-sheet.ts            # all sheets
 *   npx tsx scripts/slice-niche-sheet.ts plumbing   # one niche
 *
 * The real format is detected from magic bytes; a file whose name disagrees with its
 * content (e.g. WebP saved as .png) is renamed to the correct extension.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import {
  ALL_SHEETS,
  detectSheetFormat,
  sheetTileBounds,
  sheetTileUrl,
  type NicheSheet,
  type SheetExtension,
} from "../src/config/niche-sheets.ts";

const ROOT = path.resolve(__dirname, "..");
const PUBLIC = path.join(ROOT, "public");
const SHEETS_DIR = path.join(PUBLIC, "media", "sheets");

function resolveSheetFile(sheet: NicheSheet): { file: string; ext: SheetExtension; renamedFrom?: string } {
  const entries = existsSync(SHEETS_DIR) ? readdirSync(SHEETS_DIR) : [];
  const matches = entries.filter((name) => {
    const parsed = path.parse(name);
    return parsed.name.toLowerCase() === sheet.basename && /^\.(png|webp)$/i.test(parsed.ext);
  });
  if (!matches.length) throw new Error(`Missing sheet ${sheet.basename}.{webp,png} in ${SHEETS_DIR}`);
  // Prefer a file whose content is WebP, then PNG.
  const detected = matches
    .map((name) => {
      const full = path.join(SHEETS_DIR, name);
      return { name, full, format: detectSheetFormat(readFileSync(full).subarray(0, 16)) };
    })
    .filter((row) => row.format)
    .sort((a, b) => (a.format === "webp" ? -1 : 1) - (b.format === "webp" ? -1 : 1));
  const pick = detected[0];
  if (!pick || !pick.format) throw new Error(`${sheet.basename}: no readable PNG/WebP content`);
  const canonical = path.join(SHEETS_DIR, `${sheet.basename}.${pick.format}`);
  if (pick.full !== canonical) {
    if (existsSync(canonical)) throw new Error(`${pick.name} is ${pick.format} but ${path.basename(canonical)} already exists`);
    renameSync(pick.full, canonical);
    return { file: canonical, ext: pick.format, renamedFrom: pick.name };
  }
  return { file: canonical, ext: pick.format };
}

async function sliceSheet(sheet: NicheSheet) {
  const resolved = resolveSheetFile(sheet);
  if (resolved.ext !== sheet.ext) {
    throw new Error(`${sheet.id}: manifest says .${sheet.ext} but file is ${resolved.ext}; update src/config/niche-sheets.ts`);
  }
  const meta = await sharp(resolved.file).metadata();
  const width = meta.width ?? 0;
  const height = meta.height ?? 0;
  if (width !== sheet.width || height !== sheet.height) {
    throw new Error(`${sheet.id}: expected ${sheet.width}x${sheet.height}, got ${width}x${height}`);
  }
  const outDir = path.join(SHEETS_DIR, sheet.niche);
  mkdirSync(outDir, { recursive: true });
  const tiles = [];
  for (const tile of sheet.tiles) {
    const bounds = sheetTileBounds(sheet, width, height, tile.row, tile.col);
    const url = sheetTileUrl(tile, sheet.niche);
    const out = path.join(PUBLIC, url);
    await sharp(resolved.file).extract(bounds).webp({ quality: 90 }).toFile(out);
    const check = await sharp(out).metadata();
    if (check.width !== bounds.width || check.height !== bounds.height) {
      throw new Error(`${tile.id}: wrote ${check.width}x${check.height}, expected ${bounds.width}x${bounds.height}`);
    }
    tiles.push({ id: tile.id, row: tile.row, col: tile.col, category: tile.category, bounds, url });
  }
  // Coverage check: tiles tile the full sheet with no gap or overlap.
  const area = tiles.reduce((sum, t) => sum + t.bounds.width * t.bounds.height, 0);
  if (area !== width * height) throw new Error(`${sheet.id}: tile area ${area} != sheet area ${width * height}`);
  return { sheet: sheet.id, src: sheet.src, file: path.relative(ROOT, resolved.file), renamedFrom: resolved.renamedFrom, width, height, tiles };
}

async function main() {
const only = process.argv[2]?.toLowerCase();
const targets = ALL_SHEETS.filter((sheet) => !only || sheet.niche === only || sheet.id === only);
if (!targets.length) {
  console.error(`No sheets match "${only}"`);
  process.exit(1);
}
for (const sheet of targets) {
  const result = await sliceSheet(sheet);
  console.log(
    `${result.sheet}: ${result.file} ${result.width}x${result.height}` +
      (result.renamedFrom ? ` (renamed from ${result.renamedFrom})` : "") +
      ` -> ${result.tiles.length} tiles, full coverage OK`,
  );
  for (const t of result.tiles) {
    console.log(`  ${t.id.padEnd(17)} r${t.row} c${t.col} ${t.category.padEnd(12)} [${t.bounds.left},${t.bounds.top} ${t.bounds.width}x${t.bounds.height}] ${t.url}`);
  }
}
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
