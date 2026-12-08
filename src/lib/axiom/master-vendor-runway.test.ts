import assert from "node:assert/strict";
import test from "node:test";
import {
  classifyVendorRunway,
  pickVendorCopilotPriority,
  recommendedTopUpUsd,
  type VendorRunwayInput,
} from "./master-vendor-runway.ts";

const base = (over: Partial<VendorRunwayInput>): VendorRunwayInput => ({
  vendorId: "twilio",
  liveBalanceUsd: 40,
  trackedCreditUsd: 0,
  monthlyMinimumUsd: 25,
  nextRenewalDate: null,
  renewalDueDays: null,
  ...over,
});

test("classify vendor runway: green, yellow near min, red below min and past due", () => {
  assert.equal(classifyVendorRunway(base({ liveBalanceUsd: 40 })), "green");
  assert.equal(classifyVendorRunway(base({ liveBalanceUsd: 28 })), "yellow");
  assert.equal(classifyVendorRunway(base({ liveBalanceUsd: 8 })), "red");
  assert.equal(classifyVendorRunway(base({ liveBalanceUsd: 40, renewalDueDays: 3 })), "yellow");
  assert.equal(classifyVendorRunway(base({ liveBalanceUsd: 40, renewalDueDays: -1 })), "red");
});

test("copilot picks red vendors before yellow", () => {
  const pick = pickVendorCopilotPriority([
    {
      vendorId: "resend",
      label: "Resend",
      status: "yellow",
      recommendedTopUpUsd: 25,
      why: "low",
    },
    {
      vendorId: "twilio",
      label: "Twilio",
      status: "red",
      recommendedTopUpUsd: 50,
      why: "critical",
    },
  ]);
  assert.equal(pick?.vendorId, "twilio");
});

test("recommended top-up scales with gap", () => {
  const low = recommendedTopUpUsd(base({ liveBalanceUsd: 5 }), "red");
  assert.ok(low >= 25);
});