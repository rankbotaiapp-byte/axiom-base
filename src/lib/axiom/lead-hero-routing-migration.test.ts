import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

test("0133 migration adds per-lead hero override columns", () => {
  const sql = readFileSync(join(process.cwd(), "migrations", "0133_lead_hero_media_columns.sql"), "utf8");
  assert.match(sql, /custom_hero_image_url/);
  assert.match(sql, /custom_hero_mp4_url/);
  assert.match(sql, /hero_overlay_enabled/);
});