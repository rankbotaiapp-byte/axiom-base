import { getRequest, setCookie } from "@/lib/tanstack-start-server-shim";
import { env } from "@/lib/env.server";
import { masterKeyUsable, masterKeysMatch, signMasterPass, verifyMasterPass } from "./master-bypass";
import { MASTER_COOKIE, MASTER_MAX_AGE_SECONDS } from "./master-owner";

export function bypassSecret(): string | undefined {
  const raw = env("MASTER_ADMIN_BYPASS_KEY");
  const value = typeof raw === "string" ? raw.trim() : raw;
  return masterKeyUsable(value) ? value : undefined;
}

export function bypassConfigured(): boolean {
  return Boolean(bypassSecret());
}

function readCookie(request: Request): string {
  const raw = request.headers.get("cookie") ?? "";
  const part = raw
    .split(";")
    .map((piece) => piece.trim())
    .find((piece) => piece.startsWith(`${MASTER_COOKIE}=`));
  if (!part) return "";
  const value = part.slice(MASTER_COOKIE.length + 1);
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** Signed cookie check straight off the request. Pure crypto, never touches the DB. */
export function requestHasMasterCookie(request: Request, nowSeconds = Math.floor(Date.now() / 1000)): boolean {
  const secret = bypassSecret();
  if (!secret) return false;
  try {
    return verifyMasterPass(secret, readCookie(request), nowSeconds);
  } catch {
    return false;
  }
}

/** Raw owner key from `x-master-key` or `Authorization: Bearer` (no DB). */
export function readMasterKeyFromRequest(request: Request): string {
  const fromHeader = request.headers.get("x-master-key")?.trim() ?? "";
  if (fromHeader) return fromHeader;
  const header = request.headers.get("authorization") ?? "";
  return /^Bearer\s+(\S+)$/i.exec(header.trim())?.[1]?.trim() ?? "";
}

/** Signed cookie, `x-master-key`, or `Authorization: Bearer` match. No DB. */
export function requestHasMasterBypass(request: Request): boolean {
  if (requestHasMasterCookie(request)) return true;
  const candidate = readMasterKeyFromRequest(request);
  return Boolean(candidate && acceptMasterKey(candidate));
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "::1", "[::1]", "::ffff:127.0.0.1"]);

function hostnameOf(raw: string): string {
  const value = raw.split(",")[0]?.trim() ?? "";
  if (!value) return "";
  try {
    return new URL(`http://${value}`).hostname.toLowerCase();
  } catch {
    return value.toLowerCase();
  }
}

/** Host (and any proxy-forwarded host/client) are all this machine. */
function loopbackRequest(request: Request): boolean {
  const host = hostnameOf(request.headers.get("host") ?? "");
  if (!LOOPBACK.has(host)) return false;
  const fwdHost = request.headers.get("x-forwarded-host");
  if (fwdHost && !LOOPBACK.has(hostnameOf(fwdHost))) return false;
  // Next's dev server sets x-forwarded-for to the socket peer, so a LAN client
  // spoofing `Host: localhost` still shows its real address here.
  const fwdFor = request.headers.get("x-forwarded-for");
  if (fwdFor && !fwdFor.split(",").every((part) => LOOPBACK.has(part.trim().toLowerCase()))) return false;
  return true;
}

/**
 * Zero-click desk on `npm run dev` at localhost / 127.0.0.1.
 * Hard-off on any production signal (NODE_ENV, VERCEL, VERCEL_ENV) and when
 * the request came from another machine. Opt out with MASTER_LOCAL_AUTO_ATTACH=0.
 */
export function localAutoAttachAllowed(request: Request): boolean {
  if (process.env.NODE_ENV === "production") return false;
  if (process.env.VERCEL || process.env.VERCEL_ENV) return false;
  const flag = env("MASTER_LOCAL_AUTO_ATTACH")?.toLowerCase();
  if (flag === "0" || flag === "false" || flag === "off") return false;
  if (!bypassConfigured()) return false;
  return loopbackRequest(request);
}

export function hasValidMasterCookie(nowSeconds = Math.floor(Date.now() / 1000)): boolean {
  const secret = bypassSecret();
  if (!secret) return false;
  try {
    return verifyMasterPass(secret, readCookie(getRequest()), nowSeconds);
  } catch {
    return false;
  }
}

export function refreshMasterCookie(): void {
  const secret = bypassSecret();
  if (!secret) throw new Error("Master bypass is not configured");
  const request = getRequest();
  const forwarded = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const secure = forwarded ? forwarded === "https" : new URL(request.url).protocol === "https:";
  const exp = Math.floor(Date.now() / 1000) + MASTER_MAX_AGE_SECONDS;
  setCookie(MASTER_COOKIE, signMasterPass(secret, exp), {
    path: "/",
    httpOnly: true,
    secure,
    sameSite: "lax",
    maxAge: MASTER_MAX_AGE_SECONDS,
  });
}

export function acceptMasterKey(key: string): boolean {
  const secret = bypassSecret();
  const trimmed = key.trim();
  if (!secret || !masterKeyUsable(trimmed)) return false;
  return masterKeysMatch(trimmed, secret);
}

export function readMasterEntry(): { access: "bypass" | "signed-out"; configured: boolean } {
  const configured = bypassConfigured();
  if (configured && hasValidMasterCookie()) {
    refreshMasterCookie();
    return { access: "bypass", configured: true };
  }
  return { access: "signed-out", configured };
}
