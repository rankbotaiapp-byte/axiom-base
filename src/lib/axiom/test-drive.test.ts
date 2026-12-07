import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  conditionalForwardingCodes,
  isTestDriveBookReply,
  nicheEmergencyTestSms,
  testDriveBookedReceipt,
  TEST_DRIVE_MESSAGE_KIND,
  testDriveRateAllowed,
} from "./test-drive.ts";

const root = join(dirname(fileURLToPath(import.meta.url)));

test("test-drive reply 1 or 2 books without Stripe graduation wiring", () => {
  assert.equal(isTestDriveBookReply("1"), true);
  assert.equal(isTestDriveBookReply("2 please"), true);
  assert.match(testDriveBookedReceipt({ businessName: "Ridge Air" }), /BOOKED \(TEST-DRIVE\)/);
  assert.doesNotMatch(testDriveBookedReceipt({ businessName: "Ridge Air" }), /\$150/);
  const server = readFileSync(join(root, "test-drive.server.ts"), "utf8");
  assert.match(server, /test_drive_sessions[\s\S]*is_simulated[\s\S]*\btrue\b/);
  assert.doesNotMatch(server, /activateAfterFirstRealLead/);
  assert.match(server, /destinationSuppressed/);
  const twilio = readFileSync(join(root, "twilio-booking.server.ts"), "utf8");
  assert.match(twilio, /handleTestDriveInbound/);
});

test("test-drive API route and rate limits are defined", () => {
  const route = readFileSync(join(root, "../../app/api/t/[slug]/test-drive/route.ts"), "utf8");
  assert.match(route, /startOwnerTestDrive/);
  const server = readFileSync(join(root, "test-drive.server.ts"), "utf8");
  assert.match(server, /TEST_DRIVE_RATE_PER_PHONE_HOUR/);
  assert.match(server, /TEST_DRIVE_RATE_PER_SLUG_DAY/);
  assert.equal(TEST_DRIVE_MESSAGE_KIND, "owner_test_drive");
});

test("conditional forwarding codes match carrier patterns", () => {
  const codes = conditionalForwardingCodes("+15415550199");
  assert.match(codes.attTmobileEnable, /^\*61\*/);
  assert.equal(codes.attTmobileDisable, "##61#");
  assert.match(codes.verizonEnable, /^\*71/);
  assert.equal(codes.verizonDisable, "*73");
});

test("niche emergency test SMS is labeled test-drive", () => {
  assert.match(nicheEmergencyTestSms({ businessName: "Joe's Plumbing", niche: "plumbing" }), /test-drive/i);
});

test("POST test-drive rate limit blocks a 4th send in the same hour", () => {
  assert.equal(testDriveRateAllowed(0, 0).ok, true);
  assert.equal(testDriveRateAllowed(2, 0).ok, true);
  const blocked = testDriveRateAllowed(3, 0);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, "rate_limit_phone");
  const slugBlocked = testDriveRateAllowed(0, 10);
  assert.equal(slugBlocked.ok, false);
  assert.equal(slugBlocked.reason, "rate_limit_slug");
});

test("POST test-drive maps STOP suppression to a blocked response", () => {
  const route = readFileSync(join(root, "../../app/api/t/[slug]/test-drive/route.ts"), "utf8");
  assert.match(route, /code: result\.code/);
  assert.match(route, /message_kind: "owner_test_drive"/);
  const server = readFileSync(join(root, "test-drive.server.ts"), "utf8");
  assert.match(server, /code: "suppressed"/);
  assert.match(server, /destinationSuppressed/);
});

test("reply 1 confirms test-drive with BOOKED receipt only", () => {
  assert.match(testDriveBookedReceipt({ businessName: "Demo HVAC" }), /BOOKED \(TEST-DRIVE\)/);
  const server = readFileSync(join(root, "test-drive.server.ts"), "utf8");
  assert.match(server, /status = 'booked'/);
  assert.doesNotMatch(server, /activateAfterFirstRealLead/);
  const twilio = readFileSync(join(root, "twilio-booking.server.ts"), "utf8");
  assert.ok(twilio.indexOf("handleTestDriveInbound") < twilio.indexOf("handleOwnerJobLeadAccept"));
});