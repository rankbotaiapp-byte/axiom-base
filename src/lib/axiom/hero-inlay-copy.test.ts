import assert from "node:assert/strict";
import test from "node:test";
import {
  clampInlayBusinessName,
  clampInlayPhone,
  formatInlayVanCallout,
} from "./hero-inlay-copy.ts";

test("inlay copy clamps long business names without emptying", () => {
  const long = "A".repeat(80);
  const out = clampInlayBusinessName(long);
  assert.ok(out.endsWith("…"));
  assert.ok(out.length < long.length);
});

test("inlay van callout tolerates missing phone or name", () => {
  assert.equal(formatInlayVanCallout("", "(541) 555-0142"), "(541) 555-0142");
  assert.equal(formatInlayVanCallout("Acme Plumbing", ""), "Acme Plumbing");
  assert.match(formatInlayVanCallout("Acme", "555-0142"), /Acme/);
});