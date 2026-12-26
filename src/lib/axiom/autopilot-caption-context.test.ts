import assert from "node:assert/strict";
import test from "node:test";
import {
  buildProofCaptionContextLine,
  composeProofCaption,
  proofCaptionLocalTimeLabel,
} from "./autopilot-caption.ts";

test("composeProofCaption includes weather/time context when provided", () => {
  const withCtx = composeProofCaption({
    shopName: "Miller Plumbing",
    city: "Medford",
    tradeLabel: "plumbing",
    proofAtom: "Camera-scoped a kitchen drain and cleared the clog",
    localContext: {
      localTimeLabel: "Friday afternoon",
      weatherHeadline: "Freeze overnight in Medford",
    },
  });
  assert.equal(withCtx.ok, true);
  if (!withCtx.ok) return;
  assert.match(withCtx.caption, /Miller Plumbing/);
  assert.match(withCtx.caption, /Freeze overnight/);
  assert.match(withCtx.caption, /Friday afternoon/);
});

test("composeProofCaption falls back without localContext", () => {
  const plain = composeProofCaption({
    shopName: "Miller Plumbing",
    city: "Medford",
    tradeLabel: "plumbing",
    proofAtom: "Camera-scoped a kitchen drain and cleared the clog",
  });
  assert.equal(plain.ok, true);
  if (!plain.ok) return;
  assert.doesNotMatch(plain.caption, /Freeze overnight/);
});

test("buildProofCaptionContextLine and local time label are safe when empty", () => {
  assert.equal(buildProofCaptionContextLine(undefined), "");
  assert.equal(buildProofCaptionContextLine({}), "");
  const label = proofCaptionLocalTimeLabel(new Date("2026-12-25T21:00:00.000Z"), "America/Los_Angeles");
  assert.ok(label.length > 0);
});