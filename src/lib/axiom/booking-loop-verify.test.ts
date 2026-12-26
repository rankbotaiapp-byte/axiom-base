import assert from "node:assert/strict";
import test from "node:test";
import {
  BOOKING_LOOP_SLUG_PREFIX,
  CANARY_TAG,
  canarySlug,
  canaryTestRunId,
  formatWallInZone,
  liveNotifyBlockedReason,
  liveNotifyRequested,
  SHOP_TIME_ZONE,
  utcFromZonedWall,
} from "./booking-loop-verify.ts";

test("live notify is off unless --live-notify or VERIFY_LIVE_NOTIFY=1", () => {
  assert.equal(liveNotifyRequested([]), false);
  assert.equal(liveNotifyRequested(["verify:booking-loop"]), false);
  assert.equal(liveNotifyRequested(["--live-notify"]), true);
  assert.equal(liveNotifyRequested([], { VERIFY_LIVE_NOTIFY: "1" }), true);
});

test("canary tags prefix test_run_id and slug", () => {
  assert.equal(canaryTestRunId("run_abc"), `${CANARY_TAG}run_abc`);
  assert.equal(canaryTestRunId(`${CANARY_TAG}run_abc`), `${CANARY_TAG}run_abc`);
  assert.match(canarySlug("run_abcXYZ"), new RegExp(`^${BOOKING_LOOP_SLUG_PREFIX}`));
});

test("live notify refuses 555 numbers and missing dests", () => {
  assert.match(liveNotifyBlockedReason("", "a@b.com"), /required/);
  assert.match(liveNotifyBlockedReason("+15551218901", "a@b.com"), /555/);
  assert.match(liveNotifyBlockedReason("+15412001234", "not-an-email"), /email/);
  assert.equal(liveNotifyBlockedReason("+15412001234", "canary@example.com"), "");
});

test("Pacific wall time round-trips through timestamptz (PDT)", () => {
  const utc = utcFromZonedWall(SHOP_TIME_ZONE, "2026-07-15T09:00:00");
  assert.equal(utc.toISOString(), "2026-07-15T16:00:00.000Z");
  assert.equal(formatWallInZone(utc.toISOString(), SHOP_TIME_ZONE), "2026-07-15T09:00:00");
});
