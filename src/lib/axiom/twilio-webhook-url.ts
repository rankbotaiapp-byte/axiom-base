import { normalizePublicOrigin } from "./public-app-url";

function trim(value: string | undefined | null): string {
  return (value ?? "").trim();
}

/**
 * Origin used to verify Twilio `X-Twilio-Signature`.
 * Canonical deploy URLs win; forwarded headers are fallback only when unset.
 */
export function resolveTwilioWebhookBaseUrl(input?: {
  requestUrl?: string;
  forwardedProto?: string | null;
  forwardedHost?: string | null;
}): string {
  const canonical = [
    process.env.TWILIO_WEBHOOK_BASE_URL,
    process.env.APP_BASE_URL,
    process.env.APP_URL,
    process.env.NEXT_PUBLIC_APP_URL,
    process.env.VITE_APP_URL,
  ];
  for (const candidate of canonical) {
    const origin = normalizePublicOrigin(trim(candidate));
    if (origin) return origin;
  }

  const vercel = trim(process.env.VERCEL_URL);
  if (vercel) {
    const origin = normalizePublicOrigin(vercel.startsWith("http") ? vercel : `https://${vercel}`);
    if (origin) return origin;
  }

  const proto = trim(input?.forwardedProto);
  const host = trim(input?.forwardedHost);
  if (proto && host) {
    const origin = normalizePublicOrigin(`${proto}://${host}`);
    if (origin) return origin;
  }

  if (input?.requestUrl) {
    try {
      return new URL(input.requestUrl).origin;
    } catch {
      /* fall through */
    }
  }

  return normalizePublicOrigin("http://127.0.0.1:8080") || "http://127.0.0.1:8080";
}

/** Full URL Twilio signs: origin + pathname + search (no hash). */
export function buildTwilioWebhookSignUrl(origin: string, pathname: string, search = ""): string {
  const path = pathname.startsWith("/") ? pathname : `/${pathname}`;
  const query =
    search === "" ? "" : search.startsWith("?") ? search : `?${search}`;
  return `${origin.replace(/\/$/, "")}${path}${query}`;
}

export function twilioWebhookSignUrlFromRequest(request: Request): string {
  const incoming = new URL(request.url);
  const base = resolveTwilioWebhookBaseUrl({
    requestUrl: request.url,
    forwardedProto: request.headers.get("x-forwarded-proto"),
    forwardedHost: request.headers.get("x-forwarded-host"),
  });
  return buildTwilioWebhookSignUrl(base, incoming.pathname, incoming.search);
}