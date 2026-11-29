import assert from "node:assert/strict";
import test from "node:test";
import {
  BEHAVIORAL_DWELL_MS,
  CRISIS_CLOSER_SYSTEM_RULES,
  LEAD_SALES_STAGES,
  PRIORITY_HOLD_MS,
  assertCloserEthics,
  evaluateBehavioralTrigger,
  handleCrisisCloserTurn,
  parseLeadSalesStage,
} from "./storefront-behavioral.ts";

const shop = {
  shopName: "Cascade Electric",
  phone: "(541) 555-0148",
  cities: ["Medford"],
  niche: "electrical",
};

test("behavioral triggers fire on dwell, scroll, exit-intent, and after-hours", () => {
  const noon = new Date("2026-11-27T20:00:00.000Z");
  const night = new Date("2026-11-27T08:00:00.000Z");
  assert.equal(evaluateBehavioralTrigger({ now: noon }).fire, false);
  assert.equal(evaluateBehavioralTrigger({ now: noon, dwellMs: BEHAVIORAL_DWELL_MS }).reasons.includes("dwell"), true);
  assert.equal(evaluateBehavioralTrigger({ now: noon, scrollRatio: 0.5 }).reasons.includes("scroll"), true);
  assert.equal(evaluateBehavioralTrigger({ now: noon, exitIntent: true }).reasons.includes("exit_intent"), true);
  const after = evaluateBehavioralTrigger({ now: night });
  assert.equal(after.afterHours, true);
  assert.ok(after.reasons.includes("after_hours"));
});

test("closer gives safety tips before asking for a mobile and tracks lead_sales_stage", () => {
  assert.deepEqual([...LEAD_SALES_STAGES], [
    "empathy_triage",
    "free_safety_steps",
    "consequence_framing",
    "booking_window",
    "priority_hold_or_close",
  ]);
  const first = handleCrisisCloserTurn({ ...shop, message: "Book me for a panel upgrade" });
  assert.equal(first.leadSalesStage, "free_safety_steps");
  assert.equal(first.intent, "answer");
  assert.equal(first.askedForContact, false);
  assert.match(first.reply, /breaker|panel|wet outlets/i);
  assert.doesNotMatch(first.reply, /541-555-0148|mobile \(example/i);
  assert.equal(assertCloserEthics(first), true);
  assert.match(CRISIS_CLOSER_SYSTEM_RULES, /BEFORE asking for name/);

  const framed = handleCrisisCloserTurn({
    ...shop,
    message: "ok I flipped the breaker",
    stage: first.leadSalesStage,
  });
  assert.equal(framed.leadSalesStage, "consequence_framing");
  assert.equal(framed.askedForContact, false);
  assert.match(framed.reply, /fire|wall/i);

  const windows = handleCrisisCloserTurn({
    ...shop,
    message: "what next",
    stage: framed.leadSalesStage,
  });
  assert.equal(windows.intent, "need_contact");
  assert.equal(windows.leadSalesStage, "booking_window");
  assert.equal(windows.askedForContact, true);

  const booked = handleCrisisCloserTurn({
    ...shop,
    message: "Book Ada 541-555-0148 for a panel outage",
    stage: "booking_window",
  });
  assert.equal(booked.intent, "book");
  assert.equal(booked.guestPhone, "+15415550148");
});

test("price objection holds a 15-minute tentative priority slot", () => {
  const hold = handleCrisisCloserTurn(
    { ...shop, message: "too expensive, I am getting other quotes", stage: "booking_window" },
    new Date("2026-11-27T20:00:00.000Z"),
  );
  assert.equal(hold.intent, "hold");
  assert.equal(hold.leadSalesStage, "priority_hold_or_close");
  assert.ok(hold.holdUntilIso);
  const delta = Date.parse(hold.holdUntilIso) - Date.parse("2026-11-27T20:00:00.000Z");
  assert.equal(delta, PRIORITY_HOLD_MS);
  assert.match(hold.reply, /15-minute|15 minutes/i);
});

test("gas-leak danger sends emergency services and does not collect a number", () => {
  const turn = handleCrisisCloserTurn({ ...shop, message: "I smell a gas leak in the kitchen" });
  assert.equal(turn.danger, true);
  assert.match(turn.reply, /emergency services/i);
  assert.equal(turn.askedForContact, false);
  assert.equal(parseLeadSalesStage("nope"), "empathy_triage");
});
