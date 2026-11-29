import assert from "node:assert/strict";
import test from "node:test";
import { evaluateReactivation, type ReactivationCandidate } from "./reactivation.ts";

// 18:00 UTC = 10:00 America/Los_Angeles (inside 08:00-20:00).
const DAYTIME = new Date("2026-11-28T18:00:00.000Z");
// 06:00 UTC = 22:00 America/Los_Angeles the previous evening (quiet hours).
const NIGHT = new Date("2026-11-28T06:00:00.000Z");

const base: ReactivationCandidate = {
  shopId: "shop_1",
  shopName: "Cascade Plumbing",
  niche: "plumbing",
  ownerName: "Marisol",
  customerName: "Jordan Lee",
  customerPhone: "+15412001234",
  lastJobAt: "2026-04-01T17:00:00.000Z",
  lastService: "water heater install",
};

test("due past customer gets a <=160 char ASCII check-in", () => {
  const decision = evaluateReactivation(base, DAYTIME);
  assert.equal(decision.send, true);
  if (decision.send) {
    assert.ok(decision.body.length <= 160);
    assert.match(decision.body, /^Hi Jordan, it's Marisol at Cascade Plumbing/);
  }
});

test("quiet hours, opt-out, 555, simulated, and recent jobs are held", () => {
  assert.deepEqual(evaluateReactivation(base, NIGHT), { send: false, reason: "quiet_hours" });
  assert.deepEqual(evaluateReactivation({ ...base, optedOut: true }, DAYTIME), { send: false, reason: "opt_out" });
  assert.deepEqual(evaluateReactivation({ ...base, customerPhone: "+15415550199" }, DAYTIME), {
    send: false,
    reason: "reserved_555",
  });
  assert.deepEqual(evaluateReactivation({ ...base, isSimulated: true }, DAYTIME), { send: false, reason: "simulated" });
  assert.deepEqual(evaluateReactivation({ ...base, lastJobAt: "2026-09-01T17:00:00.000Z" }, DAYTIME), {
    send: false,
    reason: "too_recent",
  });
  assert.deepEqual(evaluateReactivation({ ...base, customerPhone: "" }, DAYTIME), { send: false, reason: "no_phone" });
});
