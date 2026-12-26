import assert from "node:assert/strict";
import test from "node:test";
import { readSvixHeaders, signResendPayload, verifyResendSignature } from "./resend-webhook-signature.ts";

const secret = `whsec_${Buffer.from("test-resend-signing-key-32-bytes!").toString("base64")}`;
const body = JSON.stringify({ type: "email.bounced", data: { to: ["owner@brooksplumbing.com"] } });
const id = "msg_2abc";
const timestamp = "1766500000";

function headers(signature: string, ts = timestamp) {
  return readSvixHeaders(new Headers({ "svix-id": id, "svix-timestamp": ts, "svix-signature": signature }));
}

test("accepts a valid v1 signature among several", () => {
  const sig = signResendPayload(secret, id, timestamp, body);
  assert.equal(
    verifyResendSignature({ secret, headers: headers(`v1,bogus v1,${sig}`), body, nowSeconds: Number(timestamp) + 30 }),
    true,
  );
});

test("rejects a tampered body, wrong secret, stale timestamp or missing headers", () => {
  const sig = signResendPayload(secret, id, timestamp, body);
  const now = Number(timestamp);
  assert.equal(verifyResendSignature({ secret, headers: headers(`v1,${sig}`), body: `${body} `, nowSeconds: now }), false);
  const other = `whsec_${Buffer.from("another-signing-key").toString("base64")}`;
  assert.equal(verifyResendSignature({ secret: other, headers: headers(`v1,${sig}`), body, nowSeconds: now }), false);
  assert.equal(verifyResendSignature({ secret, headers: headers(`v1,${sig}`), body, nowSeconds: now + 3600 }), false);
  assert.equal(verifyResendSignature({ secret, headers: headers(""), body, nowSeconds: now }), false);
  assert.equal(verifyResendSignature({ secret: "", headers: headers(`v1,${sig}`), body, nowSeconds: now }), false);
});
