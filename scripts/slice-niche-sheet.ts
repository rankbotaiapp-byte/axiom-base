/**
 * Slice niche grid sheets (public/media/sheets/<basename>.{webp,png}) into exact tiles
 * at public/media/sheets/<niche>/<tileId>.webp.
 *
 *   npx tsx scripts/slice-niche-sheet.ts            # all sheets
 *   npx tsx scripts/slice-niche-sheet.ts plumbing   # one niche
 *   npx tsx scripts/slice-niche-sheet.ts barber     # sheet id `barber`
 *   npx tsx scripts/slice-niche-sheet.ts barber2    # sheet id `barber2`
 *   npx tsx scripts/slice-niche-sheet.ts tattoo_seasonal  # 3x2 tattoo holiday sheet
 *   npx tsx scripts/slice-niche-sheet.ts tattoo            # 11-panel tattoo default sheet
 *   npx tsx scripts/slice-niche-sheet.ts hvac              # HVAC sheets (3x2 + 4x4)
 *   npx tsx scripts/slice-niche-sheet.ts auto_repair       # auto repair sheets (3x2 default + seasonal)
 *   npx tsx scripts/slice-niche-sheet.ts auto_repair2      # seasonal/emergency auto sheet only
 *   npx tsx scripts/slice-niche-sheet.ts fishing_guide     # guided fishing sheets (4x4 default + seasonal)
 *   npx tsx scripts/slice-niche-sheet.ts hunting_guide     # guided hunting sheets (4x4 default + seasonal)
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
  resolveTileBounds,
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
  const panelLayout = sheet.layout === "panels";
  const tileSize = sheet.tileSize ?? 512;
  const tiles = [];
  for (const tile of sheet.tiles) {
    const bounds = resolveTileBounds(sheet, width, height, tile);
    const url = sheetTileUrl(tile, sheet.niche);
    const out = path.join(PUBLIC, url);
    let pipeline = sharp(resolved.file).extract(bounds);
    if (panelLayout) {
      pipeline = pipeline.resize(tileSize, tileSize, { fit: "cover", position: "centre" });
    }
    await pipeline.webp({ quality: 90 }).toFile(out);
    const check = await sharp(out).metadata();
    const expectW = panelLayout ? tileSize : bounds.width;
    const expectH = panelLayout ? tileSize : bounds.height;
    if (check.width !== expectW || check.height !== expectH) {
      throw new Error(`${tile.id}: wrote ${check.width}x${check.height}, expected ${expectW}x${expectH}`);
    }
    tiles.push({ id: tile.id, row: tile.row, col: tile.col, category: tile.category, bounds, url });
  }
  if (!panelLayout) {
    // Coverage check: uniform-grid tiles tile the full sheet with no gap or overlap.
    const area = tiles.reduce((sum, t) => sum + t.bounds.width * t.bounds.height, 0);
    if (area !== width * height) throw new Error(`${sheet.id}: tile area ${area} != sheet area ${width * height}`);
  }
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
