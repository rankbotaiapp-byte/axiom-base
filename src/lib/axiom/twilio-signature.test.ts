import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import {
  paramsFromUrlSearch,
  twilioSignatureDigest,
  verifyTwilioSignature,
} from "./twilio-signature.ts";
import {
  buildTwilioWebhookSignUrl,
  resolveTwilioWebhookBaseUrl,
} from "./twilio-webhook-url.ts";

const TOKEN = "test_twilio_auth_token";
const WEBHOOK_URL = "https://www.rankbotapp.com/api/webhooks/twilio/sms";

test("Twilio HMAC accepts the matching signature and rejects a forged one", () => {
  const params = { Body: "BOOK", From: "+15415550199", To: "+15415550000", MessageSid: "SM1" };
  const signature = twilioSignatureDigest(TOKEN, WEBHOOK_URL, params);
  assert.equal(verifyTwilioSignature({ authToken: TOKEN, signature, url: WEBHOOK_URL, params }), true);
  assert.equal(
    verifyTwilioSignature({ authToken: TOKEN, signature: "AAAA", url: WEBHOOK_URL, params }),
    false,
  );
  assert.equal(verifyTwilioSignature({ authToken: "", signature, url: WEBHOOK_URL, params }), false);
});

test("webhook route fail-closes unsigned requests with JSON 401 and never static-imports booking", () => {
  const src = readFileSync(new URL("../../app/api/webhooks/twilio/sms/route.ts", import.meta.url), "utf8");
  assert.match(src, /verifyTwilioSignature/);
  assert.match(src, /twilioWebhookSignUrlFromRequest/);
  assert.match(src, /TWILIO_SIGNATURE/);
  assert.match(src, /jsonError\("TWILIO_SIGNATURE", "Unauthorized", 401\)/);
  assert.match(src, /WEBHOOK_ERROR/);
  assert.doesNotMatch(src, /from "@\/lib\/axiom\/twilio-booking.server"/);
});

test("paramsFromUrlSearch copies POST fields Twilio signed", () => {
  const form = new URLSearchParams({ Body: "STOP", From: "+1555" });
  assert.deepEqual(paramsFromUrlSearch(form), { Body: "STOP", From: "+1555" });
});

test("Twilio webhook sign URL prefers TWILIO_WEBHOOK_BASE_URL over request origin", () => {
  const prevTwilio = process.env.TWILIO_WEBHOOK_BASE_URL;
  const prevApp = process.env.APP_BASE_URL;
  process.env.TWILIO_WEBHOOK_BASE_URL = "http://127.0.0.1:3005";
  delete process.env.APP_BASE_URL;
  try {
    const base = resolveTwilioWebhookBaseUrl({
      requestUrl: "http://localhost:9999/api/webhooks/twilio/sms?type=status",
      forwardedProto: "https",
      forwardedHost: "wrong.example.com",
    });
    assert.equal(base, "http://127.0.0.1:3005");
    const signed = buildTwilioWebhookSignUrl(base, "/api/twilio/inbound", "");
    assert.equal(signed, "http://127.0.0.1:3005/api/twilio/inbound");
    const params = { Body: "1", From: "+15550001", To: "+15550002", MessageSid: "SMx" };
    const sig = twilioSignatureDigest(TOKEN, signed, params);
    assert.equal(verifyTwilioSignature({ authToken: TOKEN, signature: sig, url: signed, params }), true);
  } finally {
    if (prevTwilio === undefined) delete process.env.TWILIO_WEBHOOK_BASE_URL;
    else process.env.TWILIO_WEBHOOK_BASE_URL = prevTwilio;
    if (prevApp === undefined) delete process.env.APP_BASE_URL;
    else process.env.APP_BASE_URL = prevApp;
  }
});
