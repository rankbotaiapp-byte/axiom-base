import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { evaluateDispatchGate } from "./autopilot-limits.ts";
import {
  HOLIDAY_HOOKS,
  NOAA_ALERTS_URL,
  WEEKLY_POST_MAX,
  WEEKLY_POST_MIN,
  activeHolidayHooks,
  isReserved555Number,
  mapNoaaFeaturesToSignals,
  ownerApprovalSms,
  parseNoaaAlertEvent,
  sourceVideoHash,
  stageWeeklyPosts,
  zipFromAddress,
} from "./demand-radar.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");

test("NOAA freeze alerts map to plumbing/hvac and hashes stay stable", () => {
  const parsed = parseNoaaAlertEvent("Winter Storm Warning");
  assert.deepEqual(parsed.niches, ["plumbing", "hvac"]);
  assert.equal(parseNoaaAlertEvent("Excessive Heat Warning").theme, "heat_wave");
  const signals = mapNoaaFeaturesToSignals(
    [
      {
        id: "nws_1",
        properties: {
          event: "Winter Storm Warning",
          headline: "Freeze overnight in 97501",
          geocode: { ZIP: ["97501"] },
        },
      },
    ],
    "97501",
    "plumbing",
  );
  assert.ok(signals.some((row) => row.signalType === "weather"));
  const a = sourceVideoHash(["shop", "plumbing", "freeze_watch"]);
  const b = sourceVideoHash(["shop", "plumbing", "freeze_watch"]);
  assert.equal(a, b);
  assert.notEqual(a, sourceVideoHash(["shop", "hvac", "freeze_watch"]));
});

test("weekly stager emits 5–7 pending posts and 555 numbers are blocked", () => {
  const posts = stageWeeklyPosts({
    shopId: "shop_1",
    shopName: "Accurate Plumbing",
    slug: "accurate-plumbing",
    city: "Medford",
    state: "OR",
    niche: "plumbing",
    zipCode: "97501",
    origin: "https://www.rankbotapp.com",
    now: new Date("2026-11-29T10:00:00.000Z"),
    signals: [],
  });
  assert.ok(posts.length >= WEEKLY_POST_MIN && posts.length <= WEEKLY_POST_MAX);
  assert.equal(new Set(posts.map((row) => row.sourceVideoHash)).size, posts.length);
  assert.ok(posts.every((row) => row.clipHint === "klap" || row.clipHint === "opusclip" || row.clipHint === "studio"));
  assert.equal(isReserved555Number("+15551219001"), true);
  assert.equal(isReserved555Number("+15415550199"), true);
  assert.equal(isReserved555Number("+15412001234"), false);
  assert.equal(zipFromAddress("12 Main St, Medford, OR 97501"), "97501");
  assert.match(ownerApprovalSms({ shopName: "Accurate", count: 6, approveUrl: "https://x/t/s/approve?token=a" }), /1-tap/);
  assert.ok(HOLIDAY_HOOKS.length >= 4);
  assert.ok(Array.isArray(activeHolidayHooks(new Date("2026-12-22T00:00:00.000Z"))));
});

test("Sunday owner-ops SMS bypasses weekend cold-outreach holds", () => {
  const sundayEve = new Date("2026-10-11T18:00:00.000Z");
  assert.equal(evaluateDispatchGate({ now: sundayEve, channel: "sms" }).reason, "weekend");
  assert.equal(evaluateDispatchGate({ now: sundayEve, channel: "sms", purpose: "owner_ops" }).allowed, true);
  const sql = readFileSync(join(root, "migrations/0119_demand_radar_and_weekly_approval.sql"), "utf8");
  assert.match(sql, /local_demand_signals/);
  assert.match(sql, /source_video_hash/);
  assert.match(sql, /approval_token/);
  assert.match(sql, /star_rating/);
  assert.equal(NOAA_ALERTS_URL, "https://api.weather.gov/alerts/active");
});
