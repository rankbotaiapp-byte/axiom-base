import { createHmac, timingSafeEqual } from "node:crypto";
import { logZernioWebhookEvent } from "@/lib/axiom/master-zernio-fleet.server";

function webhookSecret(): string {
  return (process.env.ZERNIO_WEBHOOK_SECRET || "").trim();
}

function verifyZernioSignature(rawBody: string, signatureHeader: string, secret: string): boolean {
  const trimmed = signatureHeader.trim();
  if (!trimmed || !secret) return false;
  const value = trimmed.startsWith("sha256=") ? trimmed.slice(7) : trimmed;
  const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
  try {
    const a = Buffer.from(value, "hex");
    const b = Buffer.from(expected, "hex");
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

function normalizeEventType(payload: Record<string, unknown>): string {
  const raw =
    payload.event ??
    payload.type ??
    payload.name ??
    (payload.data && typeof payload.data === "object"
      ? (payload.data as Record<string, unknown>).type
      : undefined);
  const text = typeof raw === "string" ? raw : "";
  return text.trim() || "zernio_event";
}

const TRACKED = new Set([
  "post-published",
  "post_published",
  "post.failed",
  "post-failed",
  "post_failed",
  "account-disconnected",
  "account_disconnected",
  "account.disconnected",
]);

function isTrackedEvent(type: string): boolean {
  const lower = type.toLowerCase();
  if (TRACKED.has(lower)) return true;
  return (
    (lower.includes("post") && (lower.includes("publish") || lower.includes("fail"))) ||
    lower.includes("disconnect")
  );
}

export async function handleZernioWebhook(request: Request): Promise<Response> {
  const secret = webhookSecret();
  const raw = await request.text();

  if (!secret) {
    return Response.json({ error: "ZERNIO_WEBHOOK_SECRET is not configured" }, { status: 503 });
  }

  const signature =
    request.headers.get("x-zernio-signature") ||
    request.headers.get("x-webhook-signature") ||
    request.headers.get("x-signature") ||
    "";

  if (!verifyZernioSignature(raw, signature, secret)) {
    return Response.json({ error: "Invalid signature" }, { status: 401 });
  }

  let payload: Record<string, unknown> = {};
  if (raw.trim()) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        payload = parsed as Record<string, unknown>;
      }
    } catch {
      return Response.json({ error: "Invalid JSON body" }, { status: 400 });
    }
  }

  const eventType = normalizeEventType(payload);
  if (isTrackedEvent(eventType)) {
    await logZernioWebhookEvent(eventType, payload);
  } else {
    await logZernioWebhookEvent(`ignored:${eventType}`, payload);
  }

  return Response.json({ ok: true, event: eventType });
}