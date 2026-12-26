/**
 * Resend webhook signatures (Svix scheme). Pure so node:test can cover it.
 * Signed content is `${svix-id}.${svix-timestamp}.${rawBody}`, HMAC-SHA256 with the
 * base64 key after the `whsec_` prefix; `svix-signature` holds space-separated `v1,<b64>`.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export const RESEND_SIGNATURE_TOLERANCE_SECONDS = 5 * 60;

export type SvixHeaders = { id: string; timestamp: string; signature: string };

export function readSvixHeaders(headers: Headers): SvixHeaders {
  return {
    id: headers.get("svix-id") ?? headers.get("webhook-id") ?? "",
    timestamp: headers.get("svix-timestamp") ?? headers.get("webhook-timestamp") ?? "",
    signature: headers.get("svix-signature") ?? headers.get("webhook-signature") ?? "",
  };
}

export function signResendPayload(secret: string, id: string, timestamp: string, body: string): string {
  const key = Buffer.from(secret.trim().replace(/^whsec_/, ""), "base64");
  return createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest("base64");
}

export function verifyResendSignature(input: {
  secret: string;
  headers: SvixHeaders;
  body: string;
  nowSeconds: number;
}): boolean {
  const { id, timestamp, signature } = input.headers;
  if (!input.secret.trim() || !id || !timestamp || !signature) return false;
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(input.nowSeconds - ts) > RESEND_SIGNATURE_TOLERANCE_SECONDS) return false;
  const expected = Buffer.from(signResendPayload(input.secret, id, timestamp, input.body));
  return signature.split(/\s+/).some((entry) => {
    const [version, value] = entry.split(",", 2);
    if (version !== "v1" || !value) return false;
    const given = Buffer.from(value);
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}
