/**
 * Dry-run the plumbing sheet pipeline for a sample tenant. In-memory only:
 * no DB writes, no Graph/GBP/Twilio/email calls. Simulation adapter only.
 *
 *   npx tsx scripts/dry-run-plumbing-sheets.ts
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { sheetTileUrl, tilesForNiche } from "../src/config/niche-sheets.ts";
import { assetPublishKey } from "../src/lib/axiom/autopilot-caption.ts";
import {
  buildSheetDryRunPreview,
  gateAutopilotChannels,
  selectSheetTile,
  type ChannelPermission,
} from "../src/lib/axiom/sheet-tiles.ts";
import { SOCIAL_PUBLISH_TARGETS } from "../src/lib/axiom/autopilot-publish.ts";

const now = new Date();
const future = new Date(now.getTime() + 30 * 86_400_000).toISOString();
const past = new Date(now.getTime() - 86_400_000).toISOString();
const cred = (expiresAt: string, status = "active", token = true) => ({
  status,
  hasAccessToken: token,
  hasRefreshToken: false,
  expiresAt,
});

const tenant = {
  shopId: "sim_stedfast",
  slug: "stedfast-plumbing-drain",
  shopName: "Stedfast Plumbing & Drain",
  niche: "plumbing",
  city: "Sample City",
};

async function main() {
  console.log(`OUTREACH_MODE=${process.env.OUTREACH_MODE ?? "(unset -> simulation)"}  adapter=simulation  network=none\n`);

  const missing = tilesForNiche("plumbing").filter((t) => !existsSync(path.join("public", sheetTileUrl(t, "plumbing"))));
  console.log(`Tiles on disk: ${32 - missing.length}/32${missing.length ? ` MISSING ${missing.map((t) => t.id).join(",")}` : ""}\n`);

  console.log("Rotation preview (next 8 posts, no owner photos):");
  const recent: string[] = [];
  for (let i = 0; i < 8; i++) {
    const pick = selectSheetTile({ niche: "plumbing", recentTileIds: recent, daySeed: 20_000 + i })!;
    console.log(`  ${i + 1}. ${pick.tile.id.padEnd(16)} ${pick.tile.category.padEnd(12)} ${pick.reason}`);
    recent.unshift(pick.tile.id);
  }

  const scenarios: { name: string; permissions: ChannelPermission[]; ownerPhotos?: string[]; usedKeys?: Set<string>; proofAtom?: string }[] = [
    {
      name: "A) web + FB granted, IG not granted, GBP autopilot off",
      permissions: [
        { target: "web_storefront", owner_granted: true, autopilot_enabled: true },
        { target: "facebook", owner_granted: true, autopilot_enabled: true, credential: cred(future) },
        { target: "instagram", owner_granted: false, autopilot_enabled: true, credential: cred(future) },
        { target: "google_business", owner_granted: true, autopilot_enabled: false, credential: cred(future) },
      ],
    },
    {
      name: "B) everything granted but FB token expired, IG missing token, GBP needs_reauth",
      permissions: [
        { target: "web_storefront", owner_granted: true, autopilot_enabled: true },
        { target: "facebook", owner_granted: true, autopilot_enabled: true, credential: cred(past) },
        { target: "instagram", owner_granted: true, autopilot_enabled: true, credential: cred(future, "active", false) },
        { target: "google_business", owner_granted: true, autopilot_enabled: true, credential: cred(future, "needs_reauth") },
      ],
      ownerPhotos: ["/api/shop-media/sim_stedfast/water-heater-swap.jpg"],
      proofAtom: "Swapped a 50-gal water heater same day",
    },
    { name: "C) no permission records at all", permissions: [] },
  ];

  for (const s of scenarios) {
    const preview = await buildSheetDryRunPreview(
      { ...tenant, permissions: s.permissions, ownerPhotos: s.ownerPhotos, usedKeys: s.usedKeys, proofAtom: s.proofAtom, recentTileIds: recent },
      { now, daySeed: 7 },
    );
    console.log(`\n${s.name}`);
    console.log(`  outreach: ${preview.outreachUrl}`);
    console.log(
      `  still:    [${preview.still.source}] ${preview.still.url}` +
        (preview.still.tile ? ` (${preview.still.tile.id}, ${preview.still.tile.category})` : ""),
    );
    console.log(`  caption:  (${preview.captionSource}) ${preview.caption || "-"}`);
    console.log(`  allowed:  ${preview.gate.allowed.join(", ") || "NONE -> nothing generated/published"}`);
    for (const b of preview.gate.blocked) console.log(`  BLOCKED:  ${b.target.padEnd(16)} ${b.reason}`);
    for (const r of preview.receipts) console.log(`  receipt:  ${r.target.padEnd(16)} ${r.status}  ${r.detail}`);
  }

  // Sanity: owner photo already used -> falls back to a tile.
  const used = new Set([assetPublishKey(tenant.shopId, "/api/shop-media/sim_stedfast/water-heater-swap.jpg")]);
  const fallback = await buildSheetDryRunPreview(
    { ...tenant, permissions: [{ target: "web_storefront", owner_granted: true, autopilot_enabled: true }], ownerPhotos: ["/api/shop-media/sim_stedfast/water-heater-swap.jpg"], usedKeys: used },
    { now, daySeed: 1 },
  );
  console.log(`\nD) owner photo already posted -> ${fallback.still.source} ${fallback.still.url}`);

  const all = gateAutopilotChannels(SOCIAL_PUBLISH_TARGETS, [], now.getTime());
  if (all.allowed.length) throw new Error("gate leaked with zero permissions");
  console.log("\nGate self-check: zero permissions -> 0 allowed channels. OK");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
