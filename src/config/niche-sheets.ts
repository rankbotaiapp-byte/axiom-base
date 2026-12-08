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
  | "social_proof"
  | "equipment"
  | "action"
  | "catch"
  | "river"
  | "lodge"
  | "booking"
  | "scouting"
  | "trophy";

/** When Autopilot picks collage stills for a season/holiday window. */
export type SheetSeasonWindow = "winter" | "spring" | "summer" | "fall" | "holiday" | "evergreen";

export type SheetTile = {
  id: string;
  /** Owning sheet id (e.g. `plumbing`, `plumbing2`). */
  sheetId: string;
  row: number;
  col: number;
  category: SheetTileCategory;
  promptContext: string;
  defaultHeadline: string;
  /** Explicit season/holiday windows; when omitted, collage-season-lock infers from copy. */
  seasonWindows?: readonly SheetSeasonWindow[];
  /** Visual subject tokens for caption lock checks (defaults to headline-derived tokens). */
  visualKeywords?: readonly string[];
  /** Pixel crop on the master sheet when `layout` is `panels` (non-uniform collage). */
  crop?: TileBounds;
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
  /** Uniform grid (default) or hand-placed panel crops. */
  layout?: "grid" | "panels";
  /** Output edge length for `panels` tiles (square, `cover` resize in the slicer). */
  tileSize?: number;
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

type PanelSpec = readonly [row: number, col: number, SheetTileCategory, string, string, TileBounds];

function definePanelSheet(input: {
  id: string;
  niche: string;
  basename: string;
  ext: SheetExtension;
  width: number;
  height: number;
  tileSize: number;
  panels: readonly PanelSpec[];
}): NicheSheet {
  const tiles: SheetTile[] = input.panels.map(([row, col, category, promptContext, defaultHeadline, crop]) => ({
    id: `${input.id}_r${row}_c${col}`,
    sheetId: input.id,
    row,
    col,
    category,
    promptContext,
    defaultHeadline,
    crop,
  }));
  const rows = tiles.reduce((max, tile) => Math.max(max, tile.row + 1), 0);
  const cols = tiles.reduce((max, tile) => Math.max(max, tile.col + 1), 0);
  return {
    id: input.id,
    niche: input.niche,
    basename: input.basename,
    src: `${SHEET_DIR}/${input.basename}.${input.ext}`,
    ext: input.ext,
    layout: "panels",
    tileSize: input.tileSize,
    rows,
    cols,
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

/** Evergreen cuts, shaves, before/after, shop atmosphere — default barber weeks. */
const BARBER_SHEET_1 = defineSheet({
  id: "barber",
  niche: "barber",
  basename: "barber-sheet-1",
  ext: "webp",
  rows: 4,
  cols: 4,
  width: 1024,
  height: 1024,
  grid: [
    [
      ["maintenance", "Barber executing a zero-gap skin fade with clippers", "Zero-gap skin fade, clean every time"],
      ["maintenance", "T-liner razor-sharp geometric hairline edge-up at the temple", "Sharp hairline edge-up you can feel"],
      ["maintenance", "Shear-over-comb precision work on the top", "Shear-over-comb shape on the top"],
      ["before_after", "Finished high skin fade profile with textured top", "High skin fade profile, finished clean"],
    ],
    [
      ["maintenance", "Client reclined with steaming hot towel over face", "Hot towel prep before the line-up"],
      ["maintenance", "Straight-razor neck shave with white shaving cream", "Straight-razor neck shave, smooth finish"],
      ["before_after", "Beard and mustache line-up with gold trimmers", "Beard and mustache sculpted to shape"],
      ["maintenance", "Cedarwood beard oil and boar-bristle brush on wooden station", "Beard oil and brush station, stocked"],
    ],
    [
      ["before_after", "Before: shaggy hair and untamed thick beard", "Before: overdue shape-up"],
      ["before_after", "After: fresh low-taper skin fade and sculpted beard", "After: low taper and sculpted beard"],
      ["before_after", "Messy hairy neckline before cleanup", "Neckline fuzz before we clean it up"],
      ["before_after", "Razor-sharp tapered neckline after trim", "Razor-sharp tapered neckline"],
    ],
    [
      ["social_proof", "Row of classic hydraulic barber chairs and lit mirrors", "Real chairs, real shop — not stock fluff"],
      ["maintenance", "Organized clipper, shear, and comb station mat", "Tools laid out and ready for your cut"],
      ["social_proof", "Barber greeting client at the shop glass door", "Walk in — we greet you by name"],
      ["fleet", "Corner barbershop exterior at twilight with glowing pole", "On the block when you need a spot tonight"],
    ],
  ],
});

/** Custom 11-panel collage: flash, healed ink, chair work, studio interiors — default tattoo weeks. */
const TATTOO_SHEET_1 = definePanelSheet({
  id: "tattoo",
  niche: "tattoo",
  basename: "tattoo-sheet-1",
  ext: "webp",
  width: 1024,
  height: 1024,
  tileSize: 512,
  panels: [
    [
      0,
      0,
      "maintenance",
      "Black-and-grey sword and roses flash on torn parchment paper",
      "Custom flash — book your design consult",
      { left: 0, top: 0, width: 248, height: 258 },
    ],
    [
      0,
      1,
      "maintenance",
      "Overhead compass rose sketch with ink bottles on a dark wood desk",
      "From sketch to skin — see the line work first",
      { left: 248, top: 0, width: 528, height: 258 },
    ],
    [
      0,
      2,
      "before_after",
      "Healed dark floral tattoo wrapping a forearm with subtle red blossom accents",
      "Healed floral wrap — saturation that holds",
      { left: 776, top: 0, width: 248, height: 258 },
    ],
    [
      1,
      0,
      "maintenance",
      "Stag head flash with antlers and fern botanicals on white art paper",
      "Stag flash ready — lock your session date",
      { left: 0, top: 258, width: 248, height: 258 },
    ],
    [
      1,
      1,
      "before_after",
      "Large illustrative chest and shoulder tattoo with floral contrast on skin",
      "Chest and shoulder coverage — healed detail up close",
      { left: 248, top: 258, width: 528, height: 258 },
    ],
    [
      1,
      2,
      "social_proof",
      "Bearded tattoo artist sketching at a desk under an amber desk lamp",
      "Real artist at the desk — not stock flash",
      { left: 776, top: 258, width: 248, height: 258 },
    ],
    [
      2,
      0,
      "maintenance",
      "Artist lining color roses and foliage on a calf in a dark studio chair",
      "Chair time this week — color packing in session",
      { left: 0, top: 516, width: 320, height: 252 },
    ],
    [
      2,
      1,
      "before_after",
      "Butterfly and floral tattoos side-by-side on a client's limbs",
      "Butterfly and florals — healed pairs on display",
      { left: 320, top: 516, width: 384, height: 252 },
    ],
    [
      2,
      2,
      "maintenance",
      "Tattooed hands sketching a butterfly flash on a clipboard",
      "Clipboard sketch before the needle hits",
      { left: 704, top: 516, width: 320, height: 252 },
    ],
    [
      3,
      0,
      "fleet",
      "Wide studio interior with leather chair, wood desk, and mood lamps",
      "Walk the studio — chairs and desks are real",
      { left: 0, top: 768, width: 512, height: 256 },
    ],
    [
      3,
      1,
      "fleet",
      "Artist at a dark workstation under warm lamp light with supplies on shelves",
      "Night sessions open — shop lit and stocked",
      { left: 512, top: 768, width: 512, height: 256 },
    ],
  ],
});

/** Seasonal 3x2: holiday gift sketches, studio atmosphere, flash art, finished ink — tattoo holiday weeks. */
const TATTOO_SHEET_SEASONAL = defineSheet({
  id: "tattoo_seasonal",
  niche: "tattoo",
  basename: "tattoo-seasonal-3x2",
  ext: "webp",
  rows: 3,
  cols: 2,
  width: 1024,
  height: 1024,
  grid: [
    [
      [
        "seasonal",
        "Holiday gift box beside pine branches with a tattoo sketch of evergreen foliage on parchment",
        "Holiday gift session — seasonal flash ready to book",
      ],
      [
        "social_proof",
        "Warm golden evening tattoo studio interior with globe lanterns and stocked shelves",
        "Real studio light — walk in and see the chairs",
      ],
    ],
    [
      [
        "seasonal",
        "Autumn floral portrait flash with closed eyes framed by leaves and dried maple sprigs",
        "Autumn portrait flash — book before the leaves drop",
      ],
      [
        "seasonal",
        "Coastal great-wave tattoo illustration with orange sunset and tree silhouette inside the curl",
        "Wave-and-sunset flash for winter sleeve planning",
      ],
    ],
    [
      [
        "before_after",
        "Color floral tattoo on skin with soft holiday bokeh lights in the background",
        "Fresh floral color — healed shots after the holidays",
      ],
      [
        "fleet",
        "Holiday-lit tattoo studio with Christmas tree and warm workstation glow",
        "Studio open through the holidays — chairs still moving",
      ],
    ],
  ],
});

/** Holidays, summer weddings, Friday rush, winter grooming — weather/holiday weeks. */
const BARBER_SHEET_2 = defineSheet({
  id: "barber2",
  niche: "barber",
  basename: "barber-sheet-2",
  ext: "webp",
  rows: 4,
  cols: 4,
  width: 1024,
  height: 1024,
  grid: [
    [
      ["seasonal", "Holiday party skin fade with festive shop background", "Holiday party fade before the guests arrive"],
      ["seasonal", "Father-and-son holiday cuts in decorated barbershop", "Father-and-son holiday chair time"],
      ["seasonal", "Formal voluminous pompadour styling with round brush", "Formal pompadour for the night out"],
      ["social_proof", "Golden evening shop floor crowded with clients", "Packed shop floor — book your slot early"],
    ],
    [
      ["seasonal", "High-and-tight summer fade at golden hour outdoors", "Summer high-and-tight fade"],
      ["social_proof", "Groomsmen laughing together inside the shop", "Groomsmen lineup before the wedding"],
      ["seasonal", "Cold-towel facial compress on closed eyes", "Cold-towel refresh on a hot day"],
      ["before_after", "Textured matte crop styling with product tray", "Textured matte crop, finished right"],
    ],
    [
      ["seasonal", "Back-to-school taper fade on a young student", "Back-to-school taper, picture-day ready"],
      ["social_proof", "Busy Friday afternoon — sweep, cuts, warm pendant lights", "Friday rush — we keep the chairs moving"],
      ["maintenance", "Sanitized barbicide jar, clippers on textured mat", "Barbicide clean — combs and clippers fresh"],
      ["maintenance", "Digital appointment tablet beside shears and clippers", "Book your next cut from the chair"],
    ],
    [
      ["seasonal", "Steaming eucalyptus winter skin hydration and lather", "Winter skin hydration before the cold air"],
      ["seasonal", "Winter beard hot-oil conditioning with thick groomed beard", "Winter beard hot-oil conditioning"],
      ["maintenance", "Late-evening precision cut with dusk in the window", "Late-evening precision cut still open"],
      ["fleet", "Night-lit corner barbershop with glowing pole and chairs", "Night-lit shop ready for tomorrow's book"],
    ],
  ],
});

/** 3x2: furnace service, comfort scenes, thermostats, coil work, wall units — default HVAC weeks. */
const HVAC_SHEET_1 = defineSheet({
  id: "hvac",
  niche: "hvac",
  basename: "hvac-sheet-1",
  ext: "webp",
  rows: 3,
  cols: 2,
  width: 1024,
  height: 1024,
  grid: [
    [
      [
        "maintenance",
        "Technician kneeling at a basement furnace inspecting ductwork and gas connections",
        "Furnace and duct inspection before the cold snap",
      ],
      [
        "seasonal",
        "Warm golden bedroom with sunset light through the window and comfortable indoor air",
        "Stay warm tonight — comfort check before guests arrive",
      ],
    ],
    [
      [
        "maintenance",
        "Hands holding a digital smart thermostat in front of warm HVAC louvers and vents",
        "Smart thermostat set right — even heat through the house",
      ],
      [
        "maintenance",
        "Technician adjusting a wall-mounted HVAC control panel and wiring at golden hour",
        "Control board and wiring tuned before peak load",
      ],
    ],
    [
      [
        "before_after",
        "Close-up of polished copper coil and tubing assembly inside an HVAC unit",
        "Clean coils and copper lines — airflow you can feel",
      ],
      [
        "fleet",
        "Modern wall-mounted climate unit in a styled living room with soft evening light",
        "Ductless wall unit installed — living room comfort on call",
      ],
    ],
  ],
});

/** Summer heat, winter freeze, tune-ups, fleet — weather and holiday weeks (AreaStatusBrief hooks). */
const HVAC_SHEET_2 = defineSheet({
  id: "hvac2",
  niche: "hvac",
  basename: "hvac-sheet-2",
  ext: "webp",
  rows: 4,
  cols: 4,
  width: 1024,
  height: 1024,
  grid: [
    [
      [
        "seasonal",
        "Outdoor AC condenser on a sunlit stone patio at golden dusk with cyan rim light",
        "AC condenser ready before the next heat spike",
      ],
      [
        "emergency",
        "Technician connecting digital refrigerant manifold gauges in cyan and amber light",
        "Cooling emergency — gauges on before the house overheats",
      ],
      [
        "seasonal",
        "Cool air flowing from a sleek ceiling register into a bright living room",
        "Ceiling supply delivering cool air where you sit",
      ],
      [
        "maintenance",
        "Frost-free copper refrigerant line and insulated suction pipe close-up",
        "Refrigerant lines sealed and insulated for summer load",
      ],
    ],
    [
      [
        "emergency",
        "Snow-dusted outdoor heat pump with warm amber porch glow at dusk",
        "Heat pump cleared and checked before the next freeze",
      ],
      [
        "emergency",
        "Technician inspecting gas burner flame and ignition inside a clean furnace",
        "Furnace ignition verified before no-heat calls stack up",
      ],
      [
        "seasonal",
        "Cozy family living room lit by warm golden lamp light on a winter evening",
        "Warm living room comfort when the cold front hits",
      ],
      [
        "maintenance",
        "Insulated attic duct run with silver foil sealing and cyan edge highlights",
        "Attic ducts sealed — heated air stays in the rooms",
      ],
    ],
    [
      [
        "maintenance",
        "Technician sliding a crisp new pleated HEPA air filter into a return slot",
        "Fresh HEPA filter — breathe easier this season",
      ],
      [
        "before_after",
        "Before-and-after clean silver condenser fins beside a dusty fouled coil",
        "Condenser fins cleaned — airflow before and after",
      ],
      [
        "maintenance",
        "UV air purifier glowing electric cyan inside an air-handler duct",
        "UV air scrubber inside the duct before pollen season",
      ],
      [
        "diagnostic",
        "Digital airflow anemometer and temperature probe on a clean tool mat",
        "Airflow and temp tested before we close the ticket",
      ],
    ],
    [
      [
        "fleet",
        "Dark HVAC service van in a residential driveway at twilight with cyan edge light",
        "Our van in your driveway — same-night cooling and heat",
      ],
      [
        "fleet",
        "Organized van cargo shelves with copper fittings, gauges, and capacitors",
        "Stocked van — most fixes finish in one trip",
      ],
      [
        "social_proof",
        "Dispatcher reviewing a live service route map on a tablet at a dark desk",
        "Live dispatch — your call routes to the next open slot",
      ],
      [
        "fleet",
        "Illuminated heating and cooling shop storefront at night with cyan and amber glow",
        "Real local shop — drive past our sign tonight",
      ],
    ],
  ],
});

/** 3x2: supercharger bay, diagnostics, tools, rotors, precision work, shop floor — default auto repair weeks. */
const AUTO_REPAIR_SHEET_1 = defineSheet({
  id: "auto_repair",
  niche: "auto_repair",
  basename: "auto-repair-sheet-1",
  ext: "webp",
  rows: 3,
  cols: 2,
  width: 1024,
  height: 1024,
  grid: [
    [
      [
        "maintenance",
        "Mechanic in a dark shop leaning over a hoodless muscle car with a chrome supercharger in cyan rim light",
        "Supercharged bay work — blower and baselines in one visit",
      ],
      [
        "diagnostic",
        "Technician holding an OBD diagnostic tablet beside an open hood with cyan screen glow",
        "OBD scan at the hood — codes before we quote",
      ],
    ],
    [
      [
        "maintenance",
        "Silver wrenches, sockets, and greased rags on a dark steel workbench with amber shop light",
        "Torque-ready sockets on the bench every morning",
      ],
      [
        "before_after",
        "Close-up of a fresh drilled brake rotor and performance caliper in a moody repair bay",
        "Fresh rotor faces — braking you can trust",
      ],
    ],
    [
      [
        "maintenance",
        "Mechanic hands tightening valve-cover hardware with a precision wrench under a warm drop light",
        "Valve-cover precision under the drop light",
      ],
      [
        "fleet",
        "Multi-bay shop interior at dusk with two mechanics under warm amber bulbs and cyan rim accents",
        "Two bays lit — night drop-offs welcome",
      ],
    ],
  ],
});

/** 3x2: roadside winter assist, frost bays, battery terminals, sunset bay — weather and holiday weeks. */
const AUTO_REPAIR_SHEET_2 = defineSheet({
  id: "auto_repair2",
  niche: "auto_repair",
  basename: "auto-repair-sheet-2",
  ext: "webp",
  rows: 3,
  cols: 2,
  width: 1024,
  height: 1024,
  grid: [
    [
      [
        "emergency",
        "Roadside winter truck assistance at dusk with headlights and sparks on a snowy shoulder",
        "Roadside winter assist — truck out before the tow bill",
      ],
      [
        "maintenance",
        "Mechanic in gloves assembling small bench components under cool fluorescent shop light",
        "Bench rebuilds — small parts done right in the bay",
      ],
    ],
    [
      [
        "seasonal",
        "Frosted engine bay and battery in cyan rim light with warm amber glow underneath",
        "Frosted bay check — battery and cables before the freeze",
      ],
      [
        "seasonal",
        "Macro frost crystals on cold-weather automotive hardware in electric cyan light",
        "Cold-start season — hardware iced and ready to test",
      ],
    ],
    [
      [
        "maintenance",
        "Frosted battery terminals sparkling in warm golden side light",
        "Corroded terminals cleaned — cold crank confidence",
      ],
      [
        "fleet",
        "SUVs at an open garage bay framed by golden sunset through the door",
        "Open bays at dusk — drop-off before the road trip",
      ],
    ],
  ],
});

/** Drift boats, river action, gear, catches, lodge — default guided-fishing weeks (4x4 grid). */
const FISHING_GUIDE_SHEET_1 = defineSheet({
  id: "fishing_guide",
  niche: "fishing_guide",
  basename: "fishing-guide-sheet-1",
  ext: "webp",
  rows: 4,
  cols: 4,
  width: 1024,
  height: 1024,
  grid: [
    [
      [
        "fleet",
        "Drift boat on a calm misty river at sunrise with evergreens along the bank",
        "Drift boat on the water — your river day starts here",
      ],
      [
        "action",
        "Guide rowing a wooden drift boat through whitewater rapids on a forest river",
        "Whitewater rows — guide in the oars through the run",
      ],
      [
        "fleet",
        "Motorized aluminum fishing skiff beached on a rocky shore at golden hour",
        "Jet skiff on the gravel bar — rigged and ready",
      ],
      [
        "river",
        "Overhead top-down view of clear shallow river water flowing over rounded stones",
        "River from above — clean water and holding lies",
      ],
    ],
    [
      [
        "equipment",
        "Close-up of baitcasting reels and rods lined up on a boat deck",
        "Rods and reels ready — matched to the hatch",
      ],
      [
        "equipment",
        "Open tackle box with colorful lures spoons and flies on a boat deck",
        "Tackle tuned — patterns for today's water",
      ],
      [
        "action",
        "Guide hands tying a fishing knot with line spool visible on the boat",
        "Fresh knots — rigs checked before launch",
      ],
      [
        "equipment",
        "Black rubberized landing net resting on a boat deck",
        "Landing net on deck — safe catch and release",
      ],
    ],
    [
      [
        "action",
        "Angler in waders mid-cast with a fly rod standing in a splashy river",
        "Fly cast in the run — waders in the current",
      ],
      [
        "catch",
        "Guide in waders holding a large silvery steelhead just above the river surface",
        "Steelhead in the net — photo then release",
      ],
      [
        "catch",
        "Extreme close-up of iridescent fresh fish scales in silver light",
        "Fresh silver — the catch up close",
      ],
      [
        "booking",
        "Two anglers on a boat celebrating with a fist bump in outdoor gear",
        "Trip booked — fist bump on the boat",
      ],
    ],
    [
      [
        "fleet",
        "Pickup truck towing a drift boat on a trailer through a misty forest road",
        "Boat on the trailer — we meet you at the ramp",
      ],
      [
        "lodge",
        "Cozy glowing log cabin nestled in evergreens at twilight",
        "Lodge at dusk — warm up between floats",
      ],
      [
        "booking",
        "Guide at a cabin desk reviewing charts on a tablet beside an antler lamp",
        "Book your drift — charts and open dates on the tablet",
      ],
      [
        "lodge",
        "Warmly lit fly shop or guide storefront at night with gear in the windows",
        "Local fly shop — gear and guides under one roof",
      ],
    ],
  ],
});

/** Spring through winter river seasons — weather, holiday, and seasonal weeks (4x4 grid). */
const FISHING_GUIDE_SHEET_2 = defineSheet({
  id: "fishing_guide2",
  niche: "fishing_guide",
  basename: "fishing-guide-sheet-2",
  ext: "webp",
  rows: 4,
  cols: 4,
  width: 1024,
  height: 1024,
  grid: [
    [
      [
        "seasonal",
        "Bright chrome spring Chinook salmon held just above emerald river water",
        "Spring chrome — Chinook at the surface",
      ],
      [
        "action",
        "Guide drift-fishing from a boat beneath blooming green spring trees",
        "Spring drift — green bank and moving water",
      ],
      [
        "river",
        "Spring mist rising off a fast emerald river at sunrise",
        "Spring mist — emerald water at sunrise",
      ],
      [
        "catch",
        "Silver salmon tail splashing in cold clear river current",
        "Tail splash — silver in the current",
      ],
    ],
    [
      [
        "seasonal",
        "Spotted rainbow trout leaping in sunlit summer riffles over rocks",
        "Summer leap — rainbow in the riffles",
      ],
      [
        "action",
        "Fly angler casting a dry fly across a golden summer river",
        "Summer dry-fly cast — golden river light",
      ],
      [
        "equipment",
        "Wooden fly box with dry flies and cork rod grip on a tan seat",
        "Dry-fly box — summer patterns ready",
      ],
      [
        "river",
        "Guide wading shallow river cobbles at warm summer dusk",
        "Warm dusk wade — summer cobbles",
      ],
    ],
    [
      [
        "seasonal",
        "Coho salmon in shallow water surrounded by golden autumn leaves",
        "Fall coho — leaves in the run",
      ],
      [
        "fleet",
        "Drift boat floating past fiery golden autumn foliage on a calm river",
        "Fall float — boat under golden trees",
      ],
      [
        "catch",
        "Angler netting a fall salmon in a quiet emerald eddy",
        "Fall net shot — salmon in the eddy",
      ],
      [
        "equipment",
        "Copper and gold spinners on dark wood with scattered autumn leaves",
        "Fall spinners — copper and gold on the bench",
      ],
    ],
    [
      [
        "seasonal",
        "Chrome winter steelhead held over misty grey-blue river water",
        "Winter steelhead — chrome in the mist",
      ],
      [
        "action",
        "Guide in rain gear rowing a drift boat through winter fog on a cold river",
        "Winter drift — fog and rain gear",
      ],
      [
        "river",
        "Snow-dusted river boulders and evergreens along an icy winter current",
        "Winter river — snow on the boulders",
      ],
      [
        "lodge",
        "Coffee mugs on a table with a warm lodge fireplace through a rain-streaked window",
        "Lodge warmth — coffee by the fire",
      ],
    ],
  ],
});

/** Outfitter rigs, optics, guided stalks, basecamp and booking — default guided-hunting weeks (4x4 grid). */
const HUNTING_GUIDE_SHEET_1 = defineSheet({
  id: "hunting_guide",
  niche: "hunting_guide",
  basename: "hunting-guide-sheet-1",
  ext: "webp",
  rows: 4,
  cols: 4,
  width: 1024,
  height: 1024,
  grid: [
    [
      [
        "fleet",
        "Dark rugged 4x4 outfitter pickup truck on a dirt trailhead at misty dawn with pine forest",
        "Outfitter rig at dawn — we meet you at the trailhead",
      ],
      [
        "fleet",
        "Pack horses and mules loaded with canvas gear on a sun-dappled pine ridge trail",
        "Pack string on the ridge — camp gear moves on hoof",
      ],
      [
        "fleet",
        "Camo-patterned UTV side-by-side with LED light bar on a timber logging road",
        "UTV on the logging road — access deep country fast",
      ],
      [
        "scouting",
        "Aerial view of a winding mountain ridge trail through conifers in morning valley fog",
        "Ridge trail from above — where we glass opening week",
      ],
    ],
    [
      [
        "equipment",
        "High-tech compound bow with carbon arrows in a quiver on a mossy log at golden hour",
        "Bow and carbon arrows — dialed before opening morning",
      ],
      [
        "equipment",
        "Scoped bolt-action rifle on a bipod overlooking a vast canyon at dusk",
        "Rifle on the glass — long-range shots pre-checked",
      ],
      [
        "equipment",
        "Binoculars, rangefinder, and folded topographic map on a weathered stump",
        "Optics and unit map — every basin mapped before the hunt",
      ],
      [
        "equipment",
        "Brass rifle cartridges and feathered broadheads on a leather gear mat",
        "Ammo and broadheads — matched to your tag and season",
      ],
    ],
    [
      [
        "scouting",
        "Guide glassing an open alpine basin with a spotting scope at sunrise",
        "Alpine glass — bulls and bucks located before first light",
      ],
      [
        "action",
        "Bowhunter in camo drawing a compound bow beside a cedar tree in forest light",
        "Draw and settle — guided stalks on your unit",
      ],
      [
        "action",
        "Two hunters hiking a steep rocky ridge at twilight with packs on their backs",
        "Ridge hike at dusk — miles in before camp",
      ],
      [
        "scouting",
        "Fresh elk and deer hoof tracks pressed into damp mountain mud and pine needles",
        "Fresh sign in the mud — we read the trail every morning",
      ],
    ],
    [
      [
        "lodge",
        "Glowing canvas wall tent basecamp in a pine forest at night with stove-pipe smoke",
        "Wall tent camp — warm basecamp between day hunts",
      ],
      [
        "action",
        "Guide packing game bags onto a large external-frame hunting pack in the woods",
        "Meat off the mountain — packed out the right way",
      ],
      [
        "lodge",
        "Timber hunting lodge trophy room with stone fireplace and mounted elk heads",
        "Lodge trophy room — celebrate the harvest after the hike",
      ],
      [
        "booking",
        "Guide at a wooden lodge desk reviewing topo maps and hunt calendar on a tablet",
        "Book your hunt — units, dates, and gear on the tablet",
      ],
    ],
  ],
});

/** Spring through winter Western game seasons — weather, holiday, and seasonal weeks (4x4 grid). */
const HUNTING_GUIDE_SHEET_2 = defineSheet({
  id: "hunting_guide2",
  niche: "hunting_guide",
  basename: "hunting-guide-sheet-2",
  ext: "webp",
  rows: 4,
  cols: 4,
  width: 1024,
  height: 1024,
  grid: [
    [
      [
        "seasonal",
        "Wild turkey tom in full strut with fanned tail in a misty sunlit green meadow",
        "Spring strut — turkey tags and guided set-ups",
      ],
      [
        "seasonal",
        "Large black bear walking through lush green spring forest undergrowth",
        "Spring bear — green-up hunts on the schedule",
      ],
      [
        "action",
        "Turkey hunter in camo at a mossy tree base calling with shotgun ready",
        "Spring calling setup — guided turkey mornings",
      ],
      [
        "seasonal",
        "Bleached shed elk antlers lying in tall vibrant green spring grass",
        "Shed season — scout next fall's bulls now",
      ],
    ],
    [
      [
        "seasonal",
        "Velvet mule deer buck on a rocky alpine ridge at sunset",
        "Summer velvet — high-country scouting trips",
      ],
      [
        "scouting",
        "Bull elk silhouette with massive rack on a mountain ridge at orange sunset",
        "Summer glass — silhouette bulls on the skyline",
      ],
      [
        "equipment",
        "Bowhunter in camo aiming a compound bow at a 3D elk target in sun-dappled forest",
        "Summer practice — 3D targets before archery season",
      ],
      [
        "scouting",
        "Guide in hat and outdoor gear glassing a vast mountain valley with binoculars",
        "High-country glass — summer basin surveys",
      ],
    ],
    [
      [
        "seasonal",
        "Bugling bull elk in golden aspens with visible breath on a cold fall morning",
        "Fall bugle — rut hunts in the aspens",
      ],
      [
        "seasonal",
        "Two rutting whitetail bucks in a frosted timber clearing",
        "Frosted timber — peak rut on private ground",
      ],
      [
        "action",
        "Pointing bird dog flushing a pheasant from tall golden grass with hunter behind",
        "Upland flush — guided bird hunts this fall",
      ],
      [
        "trophy",
        "Backlit trophy elk antlers and skull silhouette against orange sunset mountains",
        "Trophy bull — harvest photos you'll frame",
      ],
    ],
    [
      [
        "seasonal",
        "Waterfowl hunter and yellow Labrador in a frosted marsh blind at dawn with ducks overhead",
        "Winter waterfowl — marsh blinds and retriever work",
      ],
      [
        "seasonal",
        "Cottontail rabbit in deep snow with paw tracks leading toward the viewer",
        "Winter small game — tracks in fresh powder",
      ],
      [
        "action",
        "Snow-camo predator hunter calling in a snow-covered evergreen forest",
        "Winter predator calling — snow-camo setups",
      ],
      [
        "lodge",
        "Glowing snow-covered log hunting cabin at night with chimney smoke in the pines",
        "Winter lodge — warm up between cold hunts",
      ],
    ],
  ],
});

/** All sheets per niche. Rotation alternates sheets so neither repeats back-to-back. */
export const NICHE_SHEETS: Readonly<Record<string, readonly NicheSheet[]>> = {
  plumbing: [PLUMBING_SHEET_1, PLUMBING_SHEET_2, PLUMBING_SHEET_3],
  electrical: [ELECTRICAL_SHEET_1, ELECTRICAL_SHEET_2],
  barber: [BARBER_SHEET_1, BARBER_SHEET_2],
  tattoo: [TATTOO_SHEET_1, TATTOO_SHEET_SEASONAL],
  hvac: [HVAC_SHEET_1, HVAC_SHEET_2],
  auto_repair: [AUTO_REPAIR_SHEET_1, AUTO_REPAIR_SHEET_2],
  fishing_guide: [FISHING_GUIDE_SHEET_1, FISHING_GUIDE_SHEET_2],
  hunting_guide: [HUNTING_GUIDE_SHEET_1, HUNTING_GUIDE_SHEET_2],
};

export const ALL_SHEETS: readonly NicheSheet[] = Object.values(NICHE_SHEETS).flat();

const SHEET_ALIASES: Record<string, string> = {
  plumber: "plumbing",
  plumbers: "plumbing",
  electrician: "electrical",
  electricians: "electrical",
  barbershop: "barber",
  barbers: "barber",
  tattoo_shop: "tattoo",
  tattoo_studio: "tattoo",
  tattoos: "tattoo",
  heating_and_cooling: "hvac",
  hvac_contractor: "hvac",
  ac_repair: "hvac",
  auto: "auto_repair",
  mechanic: "auto_repair",
  auto_shop: "auto_repair",
  car_repair: "auto_repair",
  automotive: "auto_repair",
  fishing: "fishing_guide",
  guided_fishing: "fishing_guide",
  fishing_charter: "fishing_guide",
  river_guide: "fishing_guide",
  fly_fishing: "fishing_guide",
  hunting: "hunting_guide",
  guided_hunting: "hunting_guide",
  hunting_outfitter: "hunting_guide",
  outfitter: "hunting_guide",
  big_game_guide: "hunting_guide",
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
export function resolveTileBounds(sheet: NicheSheet, width: number, height: number, tile: SheetTile): TileBounds {
  if (tile.crop) return tile.crop;
  return sheetTileBounds(sheet, width, height, tile.row, tile.col);
}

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
