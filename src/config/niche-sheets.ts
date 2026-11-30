/**
 * Niche grid sheets: collage images per niche, sliced into square tiles that
 * Autopilot rotates as stills when an owner has no fresh proof-of-work photo.
 *
 * Pure module (no fs / sharp). Slicing lives in scripts/slice-niche-sheet.ts.
 */

/** Primary niche for outreach (`/t/{slug}?niche=plumbing`), studio fallbacks and Autopilot content. */
export const PRIMARY_NICHE = "plumbing" as const;

export const SHEET_DIR = "/media/sheets";

export type SheetExtension = "png" | "webp";
/** Preference order when several files share a sheet basename. */
export const SHEET_EXTENSIONS: readonly SheetExtension[] = ["webp", "png"];

export type SheetTileCategory =
  | "emergency"
  | "fleet"
  | "before_after"
  | "trust"
  | "seasonal"
  | "maintenance";

export type SheetTile = {
  id: string;
  /** Owning sheet id (e.g. `plumbing`, `plumbing2`). */
  sheetId: string;
  row: number;
  col: number;
  category: SheetTileCategory;
  promptContext: string;
  defaultHeadline: string;
};

export type NicheSheet = {
  /** Tile id prefix; unique across all sheets. */
  id: string;
  niche: string;
  /** File basename inside `public/media/sheets/` (extension resolved at slice time). */
  basename: string;
  /** Public URL of the full collage. */
  src: string;
  ext: SheetExtension;
  rows: number;
  cols: number;
  /** Source pixel size the tiles were sliced from. */
  width: number;
  height: number;
  tiles: readonly SheetTile[];
};

export type TileBounds = { left: number; top: number; width: number; height: number };

type TileSpec = readonly [SheetTileCategory, string, string];

function defineSheet(input: {
  id: string;
  niche: string;
  basename: string;
  ext: SheetExtension;
  rows: number;
  cols: number;
  width: number;
  height: number;
  grid: readonly (readonly TileSpec[])[];
}): NicheSheet {
  const tiles: SheetTile[] = [];
  input.grid.forEach((cells, row) =>
    cells.forEach(([category, promptContext, defaultHeadline], col) =>
      tiles.push({ id: `${input.id}_r${row}_c${col}`, sheetId: input.id, row, col, category, promptContext, defaultHeadline }),
    ),
  );
  return {
    id: input.id,
    niche: input.niche,
    basename: input.basename,
    src: `${SHEET_DIR}/${input.basename}.${input.ext}`,
    ext: input.ext,
    rows: input.rows,
    cols: input.cols,
    width: input.width,
    height: input.height,
    tiles,
  };
}

const PLUMBING_SHEET_1 = defineSheet({
  id: "plumbing",
  niche: "plumbing",
  basename: "plumbing-sheet",
  ext: "webp",
  rows: 4,
  cols: 4,
  width: 1024,
  height: 1024,
  grid: [
    [
      ["emergency", "Plumber diagnosing pipe pressure with digital gauges at dusk", "Pressure problems, diagnosed on the spot"],
      ["fleet", "Clean commercial plumbing service van parked outside a residential home at twilight", "Our van, your driveway, tonight"],
      ["before_after", "Close-up of freshly installed copper pipes and brass shutoff valves", "Fresh copper. Clean shutoffs. Done right."],
      ["trust", "Homeowner greeting a uniformed plumber at the front door", "On time, uniformed, and respectful of your home"],
    ],
    [
      ["emergency", "Emergency night plumbing van with electric cyan and warm golden-amber accent lighting", "Burst pipe at 2 AM? We're already rolling."],
      ["emergency", "Plumber inspecting under a sink with a flashlight", "Leak under the sink? Found and fixed fast."],
      ["before_after", "Organized clean utility room after a water heater upgrade", "Water heater upgrade, utility room left spotless"],
      ["seasonal", "Seasonal water heater and pipe maintenance check", "Seasonal water heater check before the cold hits"],
    ],
    [
      ["trust", "Plumber checking a digital tablet beside a service van", "Upfront quotes on the tablet before we start"],
      ["maintenance", "Precision pipe wrench and drain inspection camera gear", "Camera drain inspection: see the problem, skip the guesswork"],
      ["fleet", "Residential home exterior at dusk with a plumbing service van in the driveway", "Local plumbers, parked in your neighborhood"],
      ["fleet", "Organized parts bins and fittings inside a service van", "Stocked van means most fixes happen in one visit"],
    ],
    [
      ["emergency", "Plumber repairing a pressurized line with safety gear", "Pressurized line repair, handled safely"],
      ["before_after", "Gleaming modern bathroom plumbing fixtures after installation", "New fixtures, installed clean"],
      ["seasonal", "Early morning dispatch prep beside a plumbing van", "Early dispatch so your day isn't on hold"],
      ["trust", "Dusk exterior of a well-lit plumbing shop and bay", "A real local shop you can drive past"],
    ],
  ],
});

const PLUMBING_SHEET_2 = defineSheet({
  id: "plumbing2",
  niche: "plumbing",
  basename: "plumbing-sheet-2",
  ext: "webp",
  rows: 4,
  cols: 4,
  width: 1024,
  height: 1024,
  grid: [
    [
      ["emergency", "Sewer line camera reel and locator wand beside an open yard trench at dusk", "Sewer camera and locator: we find the break before we dig"],
      ["before_after", "Tankless water heater mounted on a concrete wall with clean pex and copper lines", "Tankless install with clean, labeled lines"],
      ["maintenance", "Plumber testing water pressure on an outdoor spigot with a brass gauge", "Water pressure tested, not guessed"],
      ["trust", "Plumber reviewing a quote on a tablet with a homeowner on a porch", "Your quote, walked through on the porch before work starts"],
    ],
    [
      ["fleet", "Back-of-van pull-out drawer rack stocked with PVC fittings, gaskets, and soldering gear at dusk", "Fittings on board, so the fix happens today"],
      ["emergency", "Plumber clearing a floor drain in a laundry room with a rotary drum snake", "Backed-up floor drain cleared with the right machine"],
      ["before_after", "Newly remodeled walk-in shower with sleek matte hardware and clean tilework", "Walk-in shower remodel, finished clean"],
      ["emergency", "Plumber replacing a main water shutoff valve in a crawlspace access area with a work light", "Main shutoff replaced, even in a tight crawlspace"],
    ],
    [
      ["fleet", "Service truck parked on a wet asphalt street at dusk with warm amber work lights illuminated", "Rain or dusk, the truck still shows up"],
      ["maintenance", "Brass pressure-reducing valve and expansion tank assembly on a main supply line", "Pressure-reducing valve and expansion tank protect your pipes"],
      ["before_after", "Plumber wiping down a newly installed kitchen sink and pull-down faucet", "New kitchen sink and faucet, wiped down before we leave"],
      ["maintenance", "Stackable tool cases and inspection flashlight set on a garage floor at dusk", "Organized gear, faster diagnosis"],
    ],
    [
      ["seasonal", "Plumber checking a sump pump basin and check valve in a basement", "Sump pump checked before storm season"],
      ["before_after", "Exterior residential yard with a clean trench line restored after a main line repair", "Main line repaired and the yard put back together"],
      ["trust", "Plumber putting on nitrile gloves and safety glasses before a service call", "Gloves on, glasses on, respect for your home"],
      ["fleet", "Dusk view of a plumbing service fleet lined up outside a shop bay", "A full local fleet ready to roll"],
    ],
  ],
});

/** All sheets per niche. Rotation alternates sheets so neither repeats back-to-back. */
export const NICHE_SHEETS: Readonly<Record<string, readonly NicheSheet[]>> = {
  plumbing: [PLUMBING_SHEET_1, PLUMBING_SHEET_2],
};

export const ALL_SHEETS: readonly NicheSheet[] = Object.values(NICHE_SHEETS).flat();

const SHEET_ALIASES: Record<string, string> = { plumber: "plumbing", plumbers: "plumbing" };

export function sheetsForNiche(niche: string | null | undefined): readonly NicheSheet[] {
  const key = (niche ?? "").trim().toLowerCase();
  return NICHE_SHEETS[key] ?? NICHE_SHEETS[SHEET_ALIASES[key] ?? ""] ?? [];
}

export function tilesForNiche(niche: string | null | undefined): SheetTile[] {
  return sheetsForNiche(niche).flatMap((sheet) => sheet.tiles);
}

/**
 * Exact integer bounds for a grid cell. Edges are floor(i * size / n), so adjacent
 * tiles share edges with no gap/overlap and the last tile ends exactly at the image edge.
 */
export function sheetTileBounds(
  sheet: Pick<NicheSheet, "rows" | "cols">,
  width: number,
  height: number,
  row: number,
  col: number,
): TileBounds {
  if (row < 0 || row >= sheet.rows || col < 0 || col >= sheet.cols) {
    throw new RangeError(`tile r${row} c${col} outside ${sheet.rows}x${sheet.cols} grid`);
  }
  const x0 = Math.floor((col * width) / sheet.cols);
  const x1 = Math.floor(((col + 1) * width) / sheet.cols);
  const y0 = Math.floor((row * height) / sheet.rows);
  const y1 = Math.floor(((row + 1) * height) / sheet.rows);
  return { left: x0, top: y0, width: x1 - x0, height: y1 - y0 };
}

/** Public URL for a pre-sliced tile (written by scripts/slice-niche-sheet.ts). */
export function sheetTileUrl(tile: Pick<SheetTile, "id">, niche: string): string {
  return `${SHEET_DIR}/${niche}/${tile.id}.webp`;
}

export function sheetTileById(tileId: string): { sheet: NicheSheet; tile: SheetTile } | undefined {
  for (const sheet of ALL_SHEETS) {
    const hit = sheet.tiles.find((t) => t.id === tileId);
    if (hit) return { sheet, tile: hit };
  }
  return undefined;
}

export function sheetTileByUrl(url: string | null | undefined): { sheet: NicheSheet; tile: SheetTile } | undefined {
  const match = /^\/media\/sheets\/[a-z0-9-]+\/([a-z0-9_]+)\.webp$/i.exec((url ?? "").split("?")[0] ?? "");
  return match ? sheetTileById(match[1]!) : undefined;
}

/** Detect the real image format from magic bytes (a `.png` name can hold WebP data). */
export function detectSheetFormat(head: Uint8Array): SheetExtension | null {
  if (head.length >= 8 && head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) return "png";
  if (
    head.length >= 12 &&
    head[0] === 0x52 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x46 &&
    head[8] === 0x57 && head[9] === 0x45 && head[10] === 0x42 && head[11] === 0x50
  ) {
    return "webp";
  }
  return null;
}
