import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import sharp from "sharp";
import { sheetTileBounds, sheetTileById } from "../../config/niche-sheets.ts";
import { cropSheetTile, loadSheetBytes, sliceTileById } from "./collage-slice.server.ts";

/** 4x4 test sheet (10 px cells, 40x40) where cell (r, c) has red = r*60, green = c*60. */
async function syntheticSheet(): Promise<Buffer> {
  const cells = [];
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      cells.push({
        input: { create: { width: 10, height: 10, channels: 3 as const, background: { r: r * 60, g: c * 60, b: 0 } } },
        left: c * 10,
        top: r * 10,
      });
    }
  }
  return sharp({ create: { width: 40, height: 40, channels: 3, background: { r: 0, g: 0, b: 0 } } })
    .composite(cells)
    .png()
    .toBuffer();
}

test("crops the exact grid cell (size and color)", async () => {
  const sheet = await syntheticSheet();
  const tile = await cropSheetTile(sheet, { rows: 4, cols: 4 }, { id: "t_r2_c1", row: 2, col: 1 }, 100);
  assert.deepEqual(tile.bounds, { left: 10, top: 20, width: 10, height: 10 });
  const { data } = await sharp(tile.bytes).raw().toBuffer({ resolveWithObject: true });
  const mid = (5 * 10 + 5) * 3;
  assert.ok(Math.abs(data[mid]! - 120) <= 6, `red ${data[mid]}`);
  assert.ok(Math.abs(data[mid + 1]! - 60) <= 6, `green ${data[mid + 1]}`);
});

test("uses the image's real size (bounds match the CLI's edge math)", async () => {
  const odd = await sharp({ create: { width: 1023, height: 1021, channels: 3, background: "#123456" } }).png().toBuffer();
  const tile = await cropSheetTile(odd, { rows: 4, cols: 4 }, { id: "x", row: 3, col: 3 });
  assert.deepEqual(tile.bounds, sheetTileBounds({ rows: 4, cols: 4 }, 1023, 1021, 3, 3));
  assert.equal(tile.bounds.left + tile.bounds.width, 1023);
  assert.equal(tile.bounds.top + tile.bounds.height, 1021);
});

test("out-of-grid cells are rejected", async () => {
  const sheet = await syntheticSheet();
  await assert.rejects(cropSheetTile(sheet, { rows: 4, cols: 4 }, { id: "bad", row: 4, col: 0 }), RangeError);
});

test("sheet bytes fall back to the origin when the file is not bundled", async () => {
  const bytes = await syntheticSheet();
  const calls: string[] = [];
  const fetcher = (async (url: string) => {
    calls.push(url);
    return new Response(new Uint8Array(bytes), { status: 200 });
  }) as unknown as typeof fetch;
  const out = await loadSheetBytes({ src: "/media/sheets/missing.webp" }, { publicDir: "/nope", origin: "https://x.test/", fetcher });
  assert.equal(calls[0], "https://x.test/media/sheets/missing.webp");
  assert.equal(out.length, bytes.length);
  await assert.rejects(loadSheetBytes({ src: "/media/sheets/missing.webp" }, { publicDir: "/nope" }));
});

test("real plumbing sheet: runtime slice is the manifest cell size", { skip: !existsSync(path.join(process.cwd(), "public/media/sheets/plumbing-sheet.webp")) }, async () => {
  const hit = sheetTileById("plumbing_r1_c3")!;
  const tile = await sliceTileById("plumbing_r1_c3");
  assert.deepEqual(tile.bounds, sheetTileBounds(hit.sheet, hit.sheet.width, hit.sheet.height, 1, 3));
  assert.equal((await sharp(tile.bytes).metadata()).format, "webp");
  await assert.rejects(sliceTileById("nope_r0_c0"), RangeError);
});
