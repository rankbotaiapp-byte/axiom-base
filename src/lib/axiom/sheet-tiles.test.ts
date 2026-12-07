import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  NICHE_SHEETS,
  PRIMARY_NICHE,
  detectSheetFormat,
  sheetTileBounds,
  sheetTileById,
  sheetTileUrl,
  tilesForNiche,
} from "../../config/niche-sheets.ts";
import { isPublishStillUrl } from "./autopilot-publish.ts";
import { assetPublishKey } from "./autopilot-caption.ts";
import {
  buildSheetDryRunPreview,
  gateAutopilotChannels,
  selectAutopilotStill,
  selectSheetTile,
  socialPermissionsFromAccounts,
  webPermissionFromProfile,
  type ChannelPermission,
} from "./sheet-tiles.ts";

const NOW = Date.parse("2026-11-30T17:00:00Z");
const FUTURE = "2027-01-30T00:00:00Z";
const PAST = "2026-11-01T00:00:00Z";

test("plumbing is primary and has three 4x4 sheets = 48 unique tiles", () => {
  assert.equal(PRIMARY_NICHE, "plumbing");
  const sheets = NICHE_SHEETS.plumbing!;
  assert.equal(sheets.length, 3);
  for (const sheet of sheets) {
    assert.equal(sheet.rows, 4);
    assert.equal(sheet.cols, 4);
    assert.equal(sheet.tiles.length, 16);
    const cells = new Set(sheet.tiles.map((t) => `${t.row},${t.col}`));
    assert.equal(cells.size, 16);
    for (const t of sheet.tiles) {
      assert.equal(t.id, `${sheet.id}_r${t.row}_c${t.col}`);
      assert.ok(t.promptContext.length > 10 && t.defaultHeadline.length >= 12);
    }
  }
  const ids = tilesForNiche("plumbing").map((t) => t.id);
  assert.equal(new Set(ids).size, 48);
  assert.equal(sheetTileById("plumbing_r1_c0")?.tile.category, "emergency");
  assert.equal(sheetTileById("plumbing2_r3_c3")?.tile.category, "fleet");
  assert.equal(sheetTileById("plumbing3_r0_c0")?.tile.sheetId, "plumbing3");
  assert.equal(tilesForNiche("plumber").length, 48);
});

test("tile bounds cover the sheet exactly, no gap/overlap, odd sizes too", () => {
  for (const [w, h] of [[1024, 1024], [1023, 1001]] as const) {
    let area = 0;
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        const b = sheetTileBounds({ rows: 4, cols: 4 }, w, h, r, c);
        area += b.width * b.height;
        if (c === 3) assert.equal(b.left + b.width, w);
        if (r === 3) assert.equal(b.top + b.height, h);
        if (c > 0) {
          const prev = sheetTileBounds({ rows: 4, cols: 4 }, w, h, r, c - 1);
          assert.equal(prev.left + prev.width, b.left);
        }
      }
    }
    assert.equal(area, w * h);
  }
  assert.deepEqual(sheetTileBounds({ rows: 4, cols: 4 }, 1024, 1024, 2, 3), { left: 768, top: 512, width: 256, height: 256 });
  assert.throws(() => sheetTileBounds({ rows: 4, cols: 4 }, 1024, 1024, 4, 0));
});

test("format detection from magic bytes", () => {
  assert.equal(detectSheetFormat(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), "png");
  assert.equal(detectSheetFormat(new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 ")), "webp");
  assert.equal(detectSheetFormat(new TextEncoder().encode("GIF89a......")), null);
});

test("tile URLs are publishable stills and exist on disk after slicing", () => {
  for (const tile of tilesForNiche("plumbing")) {
    const url = sheetTileUrl(tile, "plumbing");
    assert.ok(isPublishStillUrl(url), url);
    const file = path.join(process.cwd(), "public", url);
    if (existsSync(path.join(process.cwd(), "public/media/sheets/plumbing"))) assert.ok(existsSync(file), file);
  }
});

test("rotation: unused tiles first, never same sheet back-to-back, LRU when exhausted", () => {
  const pool = tilesForNiche("plumbing");
  const recent: string[] = [];
  for (let i = 0; i < pool.length; i++) {
    const pick = selectSheetTile({ niche: "plumbing", recentTileIds: recent, daySeed: i * 7 });
    assert.ok(pick);
    assert.equal(pick.reason, "unused");
    assert.ok(!recent.includes(pick.tile.id), `repeat ${pick.tile.id}`);
    if (recent[0]) assert.notEqual(pick.tile.sheetId, sheetTileById(recent[0])!.tile.sheetId);
    recent.unshift(pick.tile.id);
  }
  assert.equal(new Set(recent).size, pool.length);
  const next = selectSheetTile({ niche: "plumbing", recentTileIds: recent });
  assert.equal(next?.reason, "least_recent");
  assert.equal(next?.tile.id, recent[recent.length - 1]);
  assert.equal(selectSheetTile({ niche: "taxidermy" }), null);
});

test("owner proof photos win; used owner photos fall back to sheet tiles", () => {
  const owner = "/api/shop-media/shop_1/job-photo.jpg";
  const first = selectAutopilotStill({ shopId: "shop_1", niche: "plumbing", ownerPhotos: [owner], usedKeys: new Set() });
  assert.equal(first.source, "owner");
  assert.equal(first.url, owner);
  const used = new Set([assetPublishKey("shop_1", owner)]);
  const second = selectAutopilotStill({ shopId: "shop_1", niche: "plumbing", ownerPhotos: [owner], usedKeys: used });
  assert.equal(second.source, "sheet_tile");
  assert.match(second.url, /^\/media\/sheets\/plumbing\/plumbing2?_r\d_c\d\.webp$/);
});

test("gate: strict owner_granted + autopilot_enabled + live credentials", () => {
  const good = { status: "active", hasAccessToken: true, hasRefreshToken: false, expiresAt: FUTURE };
  const perms: ChannelPermission[] = [
    { target: "web_storefront", owner_granted: true, autopilot_enabled: true },
    { target: "facebook", owner_granted: true, autopilot_enabled: true, credential: good },
    { target: "instagram", owner_granted: "true", autopilot_enabled: true, credential: good },
    { target: "google_business", owner_granted: true, autopilot_enabled: false, credential: good },
  ];
  const gate = gateAutopilotChannels(["web_storefront", "facebook", "instagram", "google_business"], perms, NOW);
  assert.deepEqual(gate.allowed, ["web_storefront", "facebook"]);
  assert.deepEqual(gate.blocked, [
    { target: "instagram", reason: "owner_not_granted" },
    { target: "google_business", reason: "autopilot_disabled" },
  ]);

  const creds = gateAutopilotChannels(
    ["facebook", "instagram", "google_business"],
    [
      { target: "facebook", owner_granted: true, autopilot_enabled: true, credential: null },
      { target: "instagram", owner_granted: true, autopilot_enabled: true, credential: { ...good, expiresAt: PAST } },
      { target: "google_business", owner_granted: true, autopilot_enabled: true, credential: { ...good, status: "needs_reauth" } },
    ],
    NOW,
  );
  assert.deepEqual(creds.allowed, []);
  assert.deepEqual(creds.blocked.map((b) => b.reason), ["credentials_missing", "credentials_expired", "credentials_expired"]);

  const none = gateAutopilotChannels(["web_storefront"], [], NOW);
  assert.deepEqual(none.blocked, [{ target: "web_storefront", reason: "no_permission_record" }]);
});

test("permission sources: profile + account meta; missing meta blocks", () => {
  assert.equal(webPermissionFromProfile({}), null);
  const web = webPermissionFromProfile({ autopilotPermissions: { web_storefront: { owner_granted: true, autopilot_enabled: true } } });
  assert.equal(web?.owner_granted, true);
  const rows = socialPermissionsFromAccounts([
    { platform: "gbp", status: "active", access_token: "x", refresh_token: "r", token_expires_at: PAST, meta: '{"owner_granted":true,"autopilot_enabled":true}' },
    { platform: "facebook", status: "active", access_token: "x", refresh_token: "", token_expires_at: FUTURE },
  ]);
  const gate = gateAutopilotChannels(["google_business", "facebook"], rows, NOW);
  assert.deepEqual(gate.allowed, ["google_business"]);
  assert.deepEqual(gate.blocked, [{ target: "facebook", reason: "owner_not_granted" }]);
});

test("dry-run preview: tile caption, simulated receipts only for allowed channels", async () => {
  const preview = await buildSheetDryRunPreview(
    {
      shopId: "shop_dry",
      slug: "stedfast-plumbing-drain",
      shopName: "Stedfast Plumbing & Drain",
      niche: "plumbing",
      city: "Spokane",
      permissions: [
        { target: "web_storefront", owner_granted: true, autopilot_enabled: true },
        { target: "facebook", owner_granted: false, autopilot_enabled: true },
      ],
    },
    { now: new Date(NOW), daySeed: 3 },
  );
  assert.equal(preview.mode, "simulation");
  assert.equal(preview.still.source, "sheet_tile");
  assert.equal(preview.captionSource, "tile_headline");
  assert.ok(preview.caption.includes("Stedfast Plumbing & Drain"));
  assert.ok(preview.caption.includes(preview.still.tile!.defaultHeadline));
  assert.deepEqual(preview.gate.allowed, ["web_storefront"]);
  assert.ok(preview.receipts.every((r) => r.status === "simulated" || r.status === "skipped"));
  assert.ok(preview.receipts.every((r) => preview.gate.allowed.includes(r.target)));
  assert.equal(preview.outreachUrl, "/t/stedfast-plumbing-drain?niche=plumbing");
});
