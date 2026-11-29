import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { DEFAULT_VOICE_DAILY_CAP_CENTS } from "./voice-receptionist.ts";
import {
  AI_VOICE_DAILY_CAP_CENTS,
  evaluateOutboundGate,
  isInsidePlatformSendWindow,
  liveNotSimulatedClause,
  newTestRunId,
  shouldCountLiveRevenue,
} from "./platform-guards.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");

test("quiet hours are 08:00–20:00 Pacific and opt-out / $25 voice cap block sends", () => {
  const noonPt = new Date("2026-11-27T20:00:00.000Z");
  const midnightPt = new Date("2026-11-27T08:00:00.000Z");
  assert.equal(isInsidePlatformSendWindow(noonPt), true);
  assert.equal(isInsidePlatformSendWindow(midnightPt), false);
  assert.equal(evaluateOutboundGate({ now: midnightPt }).reason, "quiet_hours");
  assert.equal(evaluateOutboundGate({ now: noonPt, body: "STOP" }).reason, "opt_out");
  assert.equal(evaluateOutboundGate({ now: noonPt, optedOut: true }).reason, "opt_out");
  assert.equal(AI_VOICE_DAILY_CAP_CENTS, 2500);
  assert.equal(DEFAULT_VOICE_DAILY_CAP_CENTS, 2500);
  assert.equal(evaluateOutboundGate({ now: noonPt, voiceSpentCents: 2490 }).reason, "voice_cap");
  assert.equal(evaluateOutboundGate({ now: noonPt, voiceSpentCents: 100 }).allow, true);
});

test("live revenue never counts simulated rows", () => {
  assert.equal(shouldCountLiveRevenue(true), false);
  assert.equal(shouldCountLiveRevenue(false), true);
  assert.equal(shouldCountLiveRevenue(null), true);
  assert.match(liveNotSimulatedClause("a"), /a\.is_simulated/);
  assert.match(newTestRunId(), /^run_/);
});

test("0118 dead-letter table and webhook/cron signature gates are wired", () => {
  const sql = readFileSync(join(root, "../migrations/0118_platform_guards.sql"), "utf8");
  assert.match(sql, /axiom_dead_letters/);
  assert.match(sql, /test_run_id/);
  const sms = readFileSync(join(root, "app/api/webhooks/twilio/sms/route.ts"), "utf8");
  const voice = readFileSync(join(root, "app/api/webhooks/twilio/voice/route.ts"), "utf8");
  const cron = readFileSync(join(root, "lib/axiom/outreach-cron.server.ts"), "utf8");
  const stripe = readFileSync(join(root, "lib/axiom/payments.server.ts"), "utf8");
  const treasury = readFileSync(join(root, "lib/axiom/growth-engine.server.ts"), "utf8");
  assert.match(sms, /verifyTwilioSignature/);
  assert.match(voice, /verifyTwilioSignature/);
  assert.match(cron, /requireCronSecret/);
  assert.match(stripe, /verifyStripeSignature/);
  assert.match(treasury, /is_simulated/);
});
