import { NextResponse } from "next/server";
import {
  bypassConfigured,
  bypassSecret,
  localAutoAttachAllowed,
  requestHasMasterBypass,
  requestHasMasterCookie,
} from "@/lib/axiom/master-bypass.server";
import { signMasterPass } from "@/lib/axiom/master-bypass";
import {
  MASTER_COOKIE,
  MASTER_DESK_SESSION_MAX_AGE_SECONDS,
  MASTER_UNLOCK_MAX_AGE_SECONDS,
} from "@/lib/axiom/master-owner";
import {
  emptyMasterSessionJson,
  failClosedMasterSession,
} from "@/lib/axiom/master-session-response";

function noStoreJson(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });
}

export function cookieSecure(request: Request): boolean {
  const forwarded = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  if (forwarded) return forwarded === "https";
  try {
    return new URL(request.url).protocol === "https:";
  } catch {
    return false;
  }
}

/** Sign a fresh HttpOnly pass onto `response`. The raw key never enters the cookie. */
export function masterDeskCookieSecure(): boolean {
  return process.env.NODE_ENV === "production";
}

export function attachMasterCookie(response: NextResponse, request: Request, maxAgeSeconds: number): boolean {
  const secret = bypassSecret();
  if (!secret) return false;
  const exp = Math.floor(Date.now() / 1000) + maxAgeSeconds;
  response.cookies.set(MASTER_COOKIE, signMasterPass(secret, exp), {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: cookieSecure(request),
    maxAge: maxAgeSeconds,
  });
  return true;
}

/** Validated bypass-key unlock: 90-day HttpOnly pass with production-only Secure. */
export function attachMasterDeskSessionCookie(response: NextResponse, maxAgeSeconds = MASTER_DESK_SESSION_MAX_AGE_SECONDS): boolean {
  const secret = bypassSecret();
  if (!secret) return false;
  const exp = Math.floor(Date.now() / 1000) + maxAgeSeconds;
  response.cookies.set(MASTER_COOKIE, signMasterPass(secret, exp), {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: masterDeskCookieSecure(),
    maxAge: maxAgeSeconds,
  });
  return true;
}

export function clearMasterDeskSessionCookie(response: NextResponse): void {
  response.cookies.set(MASTER_COOKIE, "", {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: masterDeskCookieSecure(),
    maxAge: 0,
  });
}

function bypassAttached(extra: Record<string, unknown> = {}) {
  return noStoreJson({
    attached: true,
    bypass: true,
    configured: true,
    access: "bypass" as const,
    session: { ok: true },
    user: { ok: true },
    ...extra,
  });
}

/**
 * Probe the desk without hanging.
 *
 * Order matters: the signed cookie / Bearer key and the localhost dev attach are
 * pure crypto and answer before any database module loads. Only a request with
 * neither falls through to Better Auth (DB, bounded by the desk budget), so a
 * slow pooler can never block a valid MASTER_ADMIN_BYPASS_KEY session.
 */
export async function resolveMasterSessionGet(request: Request) {
  const configured = bypassConfigured();
  try {
    if (requestHasMasterBypass(request)) {
      const response = bypassAttached();
      // Bearer-only (sessionStorage key, cookie lost): heal the cookie.
      if (!requestHasMasterCookie(request)) attachMasterCookie(response, request, MASTER_UNLOCK_MAX_AGE_SECONDS);
      return response;
    }
    if (localAutoAttachAllowed(request)) {
      const response = bypassAttached({ auto: "localhost" });
      attachMasterCookie(response, request, MASTER_UNLOCK_MAX_AGE_SECONDS);
      return response;
    }

    const header = request.headers.get("authorization") ?? "";
    const bearer = /^Bearer\s+(\S+)$/i.exec(header.trim())?.[1] ?? "";
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const user = await getSessionUser(bearer || undefined, request.headers);
    if (!user) return emptyMasterSessionJson(configured);

    const { runWithAbortBudget } = await import("@/lib/auth/desk-budget");
    const { isPlatformOwner } = await import("@/lib/axiom/platform-owner.server");
    if (await runWithAbortBudget(() => isPlatformOwner(user.id, user.email))) {
      return noStoreJson({
        attached: true,
        configured,
        access: "session" as const,
        session: { ok: true },
        user: { id: user.id, email: user.email },
      });
    }
    const { localDevAuthAllowed } = await import("@/lib/auth/local-dev-bypass");
    if (localDevAuthAllowed()) {
      return noStoreJson({
        attached: true,
        configured,
        access: "session" as const,
        session: { ok: true },
        user: { id: user.id, email: user.email },
      });
    }
    return noStoreJson(
      { error: "Email not in MASTER_ADMIN_EMAIL allowlist", session: null, user: null },
      403,
    );
  } catch (err) {
    if (err && typeof err === "object" && "status" in err && (err as { status: unknown }).status === 401) {
      return emptyMasterSessionJson(configured);
    }
    return failClosedMasterSession(err, configured);
  }
}

export { emptyMasterSessionJson, failClosedMasterSession, masterSessionUnavailable } from "./master-session-response";
