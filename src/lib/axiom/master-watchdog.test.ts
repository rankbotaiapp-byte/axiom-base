import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { evaluateDispatchGate } from "./autopilot-limits.ts";
import { isReserved555Number } from "./demand-radar.ts";
import {
  MAX_SOCIAL_POST_RETRIES,
  PLATFORM_CREDIT_FLOOR,
  TWILIO_A2P_FILTER_CODE,
  TWILIO_CARRIER_CODES,
  bucketWatchdogIncidents,
  canRetryFailedSocialPost,
  classifyBilling,
  classifyConversionStall,
  classifyHeroMedia,
  classifyTreasury,
  incidentFingerprint,
  isRevokedOAuthError,
  isTransientPublishError,
  isTwilioCarrierWatchdogCode,
  nextPublishRetryStamp,
  ownerBillingSms,
  ownerReconnectSms,
  publishRetryCount,
} from "./master-watchdog.ts";
import { TWILIO_CARRIER_FILTER_CODE, isTwilioCarrierViolation } from "./self-correction.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");

test("watchdog classifies social retries, revoked OAuth, and Twilio carrier codes", () => {
  assert.equal(isTransientPublishError("ETIMEDOUT"), true);
  assert.equal(isTransientPublishError("Graph 503 unavailable"), true);
  assert.equal(isRevokedOAuthError("OAuthException error code 190"), true);
  assert.equal(canRetryFailedSocialPost("timeout [retry:1]"), true);
  assert.equal(canRetryFailedSocialPost("timeout [retry:3]"), false);
  assert.equal(canRetryFailedSocialPost("invalid_grant"), false);
  assert.equal(publishRetryCount("boom [retry:2]"), 2);
  assert.match(nextPublishRetryStamp("timeout"), /retry:1/);
  assert.equal(MAX_SOCIAL_POST_RETRIES, 3);
  assert.equal(isTwilioCarrierWatchdogCode("30007"), true);
  assert.equal(isTwilioCarrierWatchdogCode(TWILIO_A2P_FILTER_CODE), true);
  assert.deepEqual([...TWILIO_CARRIER_CODES], [TWILIO_CARRIER_FILTER_CODE, "30034"]);
  assert.equal(
    isTwilioCarrierViolation({ eventType: "undelivered", errorCode: "30034" }),
    true,
  );
});

test("storefront hero fallback and conversion stall flags", () => {
  const missing = classifyHeroMedia({ heroVideoUrl: "", niche: "plumbing" });
  assert.equal(missing.broken, true);
  assert.ok(missing.fallbackUrl.includes(".mp4") || missing.fallbackUrl.startsWith("/"));
  const wildlife = classifyHeroMedia({
    heroVideoUrl: "/media/snowleapard-hero.mp4",
    niche: "plumbing",
  });
  assert.equal(wildlife.broken, true);
  assert.equal(classifyConversionStall({ shopAgeDays: 20, bookingsLastWindow: 0 }), true);
  assert.equal(classifyConversionStall({ shopAgeDays: 3, bookingsLastWindow: 0 }), false);
  assert.equal(classifyConversionStall({ shopAgeDays: 20, bookingsLastWindow: 2 }), false);
});

test("stripe billing/connect and treasury floors", () => {
  assert.equal(classifyBilling({ status: "past_due" }).diagnosis, "past_due");
  assert.equal(
    classifyBilling({ status: "active", stripeConnectStatus: "none", stripeChargesEnabled: false }).diagnosis,
    "connect_incomplete",
  );
  assert.equal(
    classifyBilling({
      status: "active",
      stripeConnectStatus: "active",
      stripeChargesEnabled: true,
      stripeAccountId: "acct_1",
    }).diagnosis,
    null,
  );
  assert.equal(classifyTreasury({ pause: true, reason: "Twilio daily spend cap" }).diagnosis, "treasury_paused");
  assert.equal(classifyTreasury({ platformCreditBalance: 2 }).diagnosis, "credits_low");
  assert.equal(classifyTreasury({ totalSpendCents: 5900, totalDailyCapCents: 6000 }).diagnosis, "treasury_headroom");
  assert.equal(classifyTreasury({ platformCreditBalance: PLATFORM_CREDIT_FLOOR, totalSpendCents: 10, totalDailyCapCents: 6000 }).alert, false);
});

test("owner-ops SMS copy, 555 guards, and desk buckets", () => {
  assert.match(ownerReconnectSms({ shopName: "Accurate", reconnectUrl: "https://x/api/social/oauth" }), /1-tap/);
  assert.match(ownerBillingSms({ shopName: "Accurate", billingUrl: "https://x/s/admin/billing", kind: "past_due" }), /past due/);
  assert.equal(isReserved555Number("+15551219001"), true);
  const sundayEve = new Date("2026-10-11T18:00:00.000Z");
  assert.equal(evaluateDispatchGate({ now: sundayEve, channel: "sms" }).reason, "weekend");
  assert.equal(evaluateDispatchGate({ now: sundayEve, channel: "sms", purpose: "owner_ops" }).allowed, true);
  const buckets = bucketWatchdogIncidents([
    {
      shopId: "shop_1",
      subsystem: "storefront",
      severity: "info",
      diagnosisCode: "missing_hero",
      summary: "fixed",
      remediationTier: 1,
      actionTaken: "fallback",
      status: "auto_resolved",
    },
    {
      shopId: "shop_1",
      subsystem: "social_oauth",
      severity: "warning",
      diagnosisCode: "oauth_revoked_facebook",
      summary: "reconnect",
      remediationTier: 2,
      actionTaken: "owner_ops_sms",
      status: "pending_owner",
    },
    {
      shopId: null,
      subsystem: "twilio",
      severity: "critical",
      diagnosisCode: "carrier_30007",
      summary: "carrier",
      remediationTier: 3,
      actionTaken: "master_alert",
      status: "escalated",
    },
  ]);
  assert.equal(buckets.autoResolved.length, 1);
  assert.equal(buckets.pendingOwner.length, 1);
  assert.equal(buckets.escalations.length, 1);
  assert.equal(
    incidentFingerprint({ shopId: null, subsystem: "treasury", diagnosisCode: "credits_low" }),
    "platform:treasury:credits_low",
  );
});

test("0120 migration, cron, vercel hobby schedule, and /master wiring", () => {
  const sql = readFileSync(join(root, "migrations/0120_master_watchdog.sql"), "utf8");
  const mirror = readFileSync(join(root, "supabase/migrations/0120_master_watchdog.sql"), "utf8");
  assert.equal(sql, mirror);
  assert.match(sql, /create table if not exists watchdog_incidents/);
  assert.match(sql, /id uuid primary key default gen_random_uuid\(\)/);
  assert.match(sql, /shop_id text null/);
  assert.match(sql, /remediation_tier int not null/);
  assert.match(sql, /status text not null default 'open'/);
  assert.match(sql, /owner_magic_token/);
  assert.match(sql, /metadata jsonb not null default '\{\}'::jsonb/);
  const cron = readFileSync(join(root, "src/app/api/cron/master-watchdog/route.ts"), "utf8");
  assert.match(cron, /requireCronSecret/);
  assert.match(cron, /export async function GET/);
  assert.match(cron, /export async function POST/);
  const vercel = readFileSync(join(root, "vercel.json"), "utf8");
  assert.match(vercel, /\/api\/cron\/master-watchdog/);
  assert.match(vercel, /0 13 \* \* \*/);
  const card = readFileSync(join(root, "src/components/master/MasterWatchdogCard.tsx"), "utf8");
  assert.match(card, /Run Sweep Now/);
  assert.match(card, /\/api\/master\/watchdog/);
  const dash = readFileSync(join(root, "src/components/master/MasterAdminDashboard.tsx"), "utf8");
  assert.match(dash, /MasterWatchdogCard/);
  const server = readFileSync(join(root, "src/lib/axiom/master-watchdog.server.ts"), "utf8");
  assert.match(server, /refreshExpiringSocialTokens/);
  assert.match(server, /ownerReconnectUrl/);
  assert.match(server, /purpose: "owner_ops"/);
  assert.match(server, /isReserved555Number/);
  assert.match(server, /parseOutreachMode/);
  assert.match(server, /resolveDemoLoop|classifyHeroMedia/);
  const oauth = readFileSync(join(root, "src/lib/axiom/social-oauth.server.ts"), "utf8");
  assert.match(oauth, /export function ownerReconnectUrl/);
  assert.match(oauth, /kind: "owner_ops"/);
});
