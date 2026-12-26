import assert from "node:assert/strict";
import test from "node:test";
import { resolveSituationTag, selectSituationCreative } from "./situation-creative-router.ts";

test("resolveSituationTag honors explicit query situation", () => {
  assert.equal(resolveSituationTag({ tradeNiche: "plumbing", querySituation: "weather_freeze" }), "weather_freeze");
});

test("resolveSituationTag prioritizes missed call over dispatch flags", () => {
  assert.equal(
    resolveSituationTag({
      tradeNiche: "electrical",
      missedCallRecovery: true,
      dispatchSlotsOpen: true,
    }),
    "missed_call_recovery",
  );
});

test("selectSituationCreative returns trade-specific media template", () => {
  const pack = selectSituationCreative({
    tradeNiche: "plumbing",
    querySituation: "dispatch_open",
  });
  assert.equal(pack.situationTag, "dispatch_open");
  assert.match(pack.mediaTemplateId, /^plumbing_/);
  assert.match(pack.headline, /Dispatch open/i);
});