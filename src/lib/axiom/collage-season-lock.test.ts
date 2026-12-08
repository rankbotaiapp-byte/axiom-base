import assert from "node:assert/strict";
import test from "node:test";
import { sheetTileById } from "../../config/niche-sheets.ts";
import {
  captionLockedToTile,
  inferSeasonWindows,
  listSeasonalTilesMissingMetadata,
  SEASONAL_TRAVEL_DATES,
  tileMatchesTravelDate,
  tileSeasonProfile,
} from "./collage-season-lock.ts";

test("every seasonal sheet tile has timed windows and subject keywords", () => {
  const missing = listSeasonalTilesMissingMetadata();
  assert.deepEqual(missing, [], `undocumented seasonal tiles: ${missing.join(", ")}`);
});

test("summer barber tile is rejected for winter travel date", () => {
  const tile = sheetTileById("barber2_r1_c0")?.tile;
  assert.ok(tile);
  const profile = tileSeasonProfile(tile);
  assert.ok(profile.windows.includes("summer"));
  const winter = SEASONAL_TRAVEL_DATES[0]!;
  const match = tileMatchesTravelDate(profile, winter);
  assert.equal(match.ok, false);
});

test("winter plumbing freeze tile allowed for December travel", () => {
  const tile = sheetTileById("plumbing2_r0_c2")?.tile;
  assert.ok(tile);
  const profile = tileSeasonProfile(tile);
  const winter = SEASONAL_TRAVEL_DATES[0]!;
  assert.equal(tileMatchesTravelDate(profile, winter).ok, true);
});

test("caption lock requires tile headline hooks", () => {
  const tile = sheetTileById("fishing_guide2_r0_c0")?.tile;
  assert.ok(tile);
  const profile = tileSeasonProfile(tile);
  const spring = SEASONAL_TRAVEL_DATES[1]!;
  const good = captionLockedToTile(
    `Rogue River Fishing Guides · Grants Pass. ${tile.defaultHeadline} Book this week.`,
    profile,
    spring,
  );
  assert.equal(good.ok, true);
  const bad = captionLockedToTile("Generic book now caption with no tile subject hooks.", profile, spring);
  assert.equal(bad.ok, false);
});

test("inferSeasonWindows picks holiday from barber2 holiday fade", () => {
  const tile = sheetTileById("barber2_r0_c0")?.tile;
  assert.ok(tile);
  const windows = inferSeasonWindows(tile);
  assert.ok(windows.includes("holiday") || windows.includes("winter"));
});