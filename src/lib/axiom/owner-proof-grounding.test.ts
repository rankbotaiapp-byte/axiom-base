import assert from "node:assert/strict";
import test from "node:test";
import {
  evaluateCaptionAgainstVisibleWork,
  offlineProofCaptionGrounding,
  parseVisionGroundingVerdict,
} from "./owner-proof-grounding.ts";

test("evaluateCaptionAgainstVisibleWork rejects absent trade claims", () => {
  const verdict = evaluateCaptionAgainstVisibleWork("Replaced a full water heater today in Bend.", [
    "open panel with wires",
  ]);
  assert.equal(verdict.ok, false);
  if (!verdict.ok) assert.match(verdict.unsupported.join(" "), /replaced|water/i);
});

test("evaluateCaptionAgainstVisibleWork allows grounded captions", () => {
  const verdict = evaluateCaptionAgainstVisibleWork("Cleared the drain after snaking the main line.", [
    "drain snake on floor",
    "cleared drain line",
  ]);
  assert.equal(verdict.ok, true);
});

test("offlineProofCaptionGrounding enforces owner note verbs without vision", () => {
  const bad = offlineProofCaptionGrounding("Installed a new tankless unit today.", "camera scoped the line");
  assert.equal(bad.ok, false);
  const ok = offlineProofCaptionGrounding("Scoped the main line after a clog.", "scoped main line clog");
  assert.equal(ok.ok, true);
});

test("parseVisionGroundingVerdict reads model payload", () => {
  const parsed = parseVisionGroundingVerdict({
    visible_work: ["drain camera"],
    caption_supported: false,
    unsupported_claims: ["panel upgrade"],
  });
  assert.equal(parsed?.caption_supported, false);
  assert.deepEqual(parsed?.unsupported_claims, ["panel upgrade"]);
});