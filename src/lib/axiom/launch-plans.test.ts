import assert from "node:assert/strict";
import test from "node:test";
import { FOUNDER_LIFETIME_CENTS, STANDARD_MONTHLY_CENTS, UNLOCK_TRIAL_DAYS } from "../stripe/commercial.ts";
import { LAUNCH_PLANS } from "./launch-plans.ts";

test("launch plans match the canonical $1 / 14-day / $150 flat / $1,500 lifetime offer", () => {
  assert.equal(UNLOCK_TRIAL_DAYS, 14);
  assert.equal(FOUNDER_LIFETIME_CENTS, 150_000);
  const starter = LAUNCH_PLANS.find((plan) => plan.id === "starter");
  const lifetime = LAUNCH_PLANS.find((plan) => plan.id === "lifetime");
  assert.ok(starter && lifetime);
  assert.equal(starter.dueTodayCents, 100);
  assert.equal(starter.monthlyCents, STANDARD_MONTHLY_CENTS);
  assert.equal(starter.trialDays, 14);
  assert.equal(lifetime.dueTodayCents, 150_000);
  assert.equal(lifetime.priceLabel, "$1,500");
  assert.doesNotMatch(JSON.stringify(LAUNCH_PLANS), /30 days|\$1000|Choose Your Price|Name Your Price/);
});
