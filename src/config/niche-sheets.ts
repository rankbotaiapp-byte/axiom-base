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
  | "maintenance"
  | "diagnostic"
  | "social_proof";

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

/** Seasonal 4x4 studio sheet: freeze, peak summer, spring storms, holiday readiness (AreaStatusBrief hooks). */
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
      ["seasonal", "Outdoor hose bib wrapped in insulated freeze cover with frost on brick siding", "Freeze cover on your hose bib before the cold snap"],
      ["maintenance", "Basement copper pipes in thermal foam sleeves and heat tape with cyan rim light", "Insulate exposed lines before pipes freeze"],
      ["emergency", "Frost-covered copper joint with frozen beads and hairline freeze crack", "Freeze crack spotted early beats a burst pipe"],
      ["before_after", "Tankless water heater on a clean garage wall with soft status glow", "Tankless install ready for winter demand"],
    ],
    [
      ["seasonal", "Plumber inspecting outdoor backflow preventer and irrigation manifold at dusk", "Backflow and irrigation check before peak summer"],
      ["before_after", "Hybrid heat-pump water heater install in a spotless utility room", "High-efficiency water heater for summer load"],
      ["maintenance", "Main water shutoff valve box open with curb key in green lawn at twilight", "Know where your main shutoff is before you need it"],
      ["before_after", "Modern kitchen faucet with crystal-clear stream into stainless sink", "Strong flow and clean supply lines all season"],
    ],
    [
      ["emergency", "Cast-iron submersible sump pump in a clean pit with float switch", "Sump pump ready before spring storms hit"],
      ["maintenance", "Drain camera fiber-optic snake glowing at a cast-iron cleanout", "Camera inspection finds clogs before they back up"],
      ["emergency", "Hydro-jetter clearing a residential sewer cleanout after spring rain", "Hydro-jet the line after heavy rain"],
      ["seasonal", "French drain and downspout discharge moving rainwater from foundation at dusk", "Keep rainwater away from your foundation"],
    ],
    [
      ["before_after", "Garbage disposal install under a spotless sink with organized PEX lines", "Guest-kitchen disposal ready for the holidays"],
      ["maintenance", "Smart automatic water shutoff and leak sensor on copper main line", "Whole-home shutoff before you host"],
      ["before_after", "White toilet and brushed-nickel angle stop in a clean guest bath", "Guest bath shutoffs checked before visitors arrive"],
      ["fleet", "Emergency plumbing van in driveway at night with toolkit at open side door", "24/7 van loaded and rolling when you call"],
    ],
  ],
});

/** Copper/PEX, before-after upgrades, diagnostics, fleet — mild weather & competitor-gap weeks. */
const PLUMBING_SHEET_3 = defineSheet({
  id: "plumbing3",
  niche: "plumbing",
  basename: "plumbing-sheet-3",
  ext: "webp",
  rows: 4,
  cols: 4,
  width: 1024,
  height: 1024,
  grid: [
    [
      ["maintenance", "Copper manifold with vertical brass ball valves and cyan rim light", "Repipe manifolds and precision brass valving"],
      ["before_after", "Organized red and blue PEX lines on a wall manifold in a utility room", "Clean PEX repipe with labeled hot and cold"],
      ["maintenance", "Brass pressure-reducing valve on copper supply with cinematic edge light", "Pressure-reducing valve set to protect your lines"],
      ["maintenance", "Pipe wrench tightening a brass fitting on copper with cyan tool highlights", "Precision copper connections done right"],
    ],
    [
      ["before_after", "Rusted cast-iron P-trap under a sink before replacement", "Before: corroded drain line waiting to leak"],
      ["before_after", "New chrome P-trap and clean drainage under a white sink", "After: fresh trap and clean connections"],
      ["before_after", "Mineral-caked legacy water heater tank in a dark basement", "Before: tired tank past its reliable years"],
      ["before_after", "Modern water heater with copper expansion tank and neat piping", "After: upgraded heater with clean supply lines"],
    ],
    [
      ["diagnostic", "Thermal camera heat map of pipes behind a wall", "Thermal scan finds hidden leaks without opening walls"],
      ["diagnostic", "Ultrasonic leak detector headphones and probe on concrete", "Ultrasonic listen-in before we cut drywall"],
      ["diagnostic", "Digital pressure gauge on a hose bib reading service pressure", "Pressure test confirms steady supply"],
      ["diagnostic", "Sewer camera monitor showing inside a drain line", "Camera scope shows what is blocking the line"],
    ],
    [
      ["fleet", "Organized plumbing van interior with brass fittings under cyan LED shelves", "Stocked van, most fixes in one trip"],
      ["social_proof", "Plumber showing a tablet estimate to a homeowner on a porch at dusk", "Upfront estimate on the tablet before work starts"],
      ["maintenance", "Blue boot covers on clean drop cloth in a guest bathroom", "Floor protection and respect for your home"],
      ["fleet", "Service truck in a residential driveway at twilight with warm porch glow", "24/7 dispatch rolling in your neighborhood"],
    ],
  ],
});

/** Evergreen panels, upgrades, EV/lighting, fleet — Grants Pass Electric default weeks. */
const ELECTRICAL_SHEET_1 = defineSheet({
  id: "electrical",
  niche: "electrical",
  basename: "electrical-sheet-1",
  ext: "webp",
  rows: 4,
  cols: 4,
  width: 1024,
  height: 1024,
  grid: [
    [
      ["maintenance", "200A main panel with organized copper feeders and clean routing", "200A panel upgrades with labeled, neat wiring"],
      ["maintenance", "Electrician torquing main lugs on an open service panel", "Main lug torque and service inspection"],
      ["maintenance", "GFCI and AFCI breakers with color test buttons in a gray panel", "GFCI/AFCI protection for modern code"],
      ["maintenance", "Whole-home surge protector beside main panel with status light", "Whole-home surge protection on the service"],
    ],
    [
      ["before_after", "Messy vintage fuse box with cloth wiring before upgrade", "Before: outdated fuse box and tangled wiring"],
      ["before_after", "Clean modern 200A breaker panel on concrete wall", "After: modern breaker panel and conduit"],
      ["before_after", "Cracked yellowed two-prong outlet on aged wall", "Before: unsafe two-prong outlets"],
      ["before_after", "Modern tamper-resistant GFCI outlet with night light glow", "After: GFCI outlets that pass inspection"],
    ],
    [
      ["before_after", "Level 2 EV wall charger plugged into white electric vehicle", "Level 2 EV charger install at home"],
      ["before_after", "Living room with warm recessed LED downlights at dusk", "Recessed LED upgrades for living spaces"],
      ["before_after", "Exterior pathway and security lighting at twilight", "Security and pathway lighting outdoors"],
      ["before_after", "Brushed-metal smart dimmer on a clean wall", "Smart dimmers and modern switching"],
    ],
    [
      ["fleet", "Organized electrical service van with wire spools and tool bins", "Stocked van for faster same-day fixes"],
      ["social_proof", "Electrician showing tablet estimate to homeowner on porch", "Upfront estimate on the tablet before work"],
      ["maintenance", "Floor protection mat and checklist beside open panel", "Clean work and floor protection in your home"],
      ["fleet", "24/7 electrical dispatch van in driveway at dusk", "24/7 dispatch when power fails"],
    ],
  ],
});

/** Generators, storm repair, diagnostics, holiday loads — weather/holiday weeks. */
const ELECTRICAL_SHEET_2 = defineSheet({
  id: "electrical2",
  niche: "electrical",
  basename: "electrical-sheet-2",
  ext: "webp",
  rows: 4,
  cols: 4,
  width: 1024,
  height: 1024,
  grid: [
    [
      ["emergency", "Whole-home standby generator on gravel pad in light snow at dusk", "Standby generator before storm season"],
      ["seasonal", "Generator interlock kit and exterior power inlet with snow on ground", "Safe generator interlock and inlet"],
      ["emergency", "Storm-damaged weatherhead inspection with flashlight at twilight", "Weatherhead and mast repair after wind"],
      ["emergency", "Portable inverter generator tied to exterior wall inlet in snow", "Portable generator hookup when grid drops"],
    ],
    [
      ["seasonal", "AC disconnect box beside outdoor condenser unit", "AC disconnect service before summer peak"],
      ["diagnostic", "Clamp meter on feeder amp load inside service panel", "Feeder load test before panel upgrades"],
      ["seasonal", "Ceiling fan and smart thermostat glowing blue on wall", "Fan and thermostat comfort before heat waves"],
      ["before_after", "Solar inverter and wall-mounted battery in clean garage", "Solar and battery backup integration"],
    ],
    [
      ["diagnostic", "Thermal camera hot spot on breaker in panel", "Thermal scan finds overheating breakers"],
      ["diagnostic", "GFCI receptacle tester with lights in kitchen outlet", "Outlet tester confirms GFCI protection"],
      ["diagnostic", "Non-contact voltage tester and strippers at junction box", "Voltage check before we open walls"],
      ["diagnostic", "Attic recessed light housing between rafters with work light", "Recessed lighting inspection in attic"],
    ],
    [
      ["seasonal", "Weatherproof GFCI feeding exterior holiday string lights", "Holiday lights on protected exterior GFCI"],
      ["seasonal", "Kitchen island pendant lights over guests at night", "Holiday kitchen lighting before guests arrive"],
      ["maintenance", "240V double-pole breaker wiring for range circuit", "Dedicated range and oven circuit service"],
      ["fleet", "Emergency electrical van open at night on snowy driveway", "Night emergency electrical van on call"],
    ],
  ],
});

/** All sheets per niche. Rotation alternates sheets so neither repeats back-to-back. */
export const NICHE_SHEETS: Readonly<Record<string, readonly NicheSheet[]>> = {
  plumbing: [PLUMBING_SHEET_1, PLUMBING_SHEET_2, PLUMBING_SHEET_3],
  electrical: [ELECTRICAL_SHEET_1, ELECTRICAL_SHEET_2],
};

export const ALL_SHEETS: readonly NicheSheet[] = Object.values(NICHE_SHEETS).flat();

const SHEET_ALIASES: Record<string, string> = {
  plumber: "plumbing",
  plumbers: "plumbing",
  electrician: "electrical",
  electricians: "electrical",
};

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
