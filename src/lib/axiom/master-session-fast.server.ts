import { NextResponse } from "next/server";
import { MASTER_UNLOCK_MAX_AGE_SECONDS } from "@/lib/axiom/master-owner";
import {
  acceptMasterKey,
  bypassSecret,
  readMasterKeyFromRequest,
  requestHasMasterBypass,
  requestHasMasterCookie,
} from "@/lib/axiom/master-bypass.server";
import { attachMasterCookie, attachMasterDeskSessionCookie } from "@/lib/axiom/master-session.server";

const NO_STORE = { "cache-control": "no-store" };

/**
 * In-memory bypass key → HttpOnly cookie. No database or outbound network.
 */
export async function postMasterSessionFast(request: Request): Promise<NextResponse> {
  if (requestHasMasterBypass(request)) {
    const response = NextResponse.json({ ok: true }, { headers: NO_STORE });
    if (!requestHasMasterCookie(request)) {
      attachMasterCookie(response, request, MASTER_UNLOCK_MAX_AGE_SECONDS);
    }
    return response;
  }

  const body = (await request.json().catch(() => ({}))) as { key?: unknown; unlock?: unknown };
  const key = String(body.key ?? readMasterKeyFromRequest(request)).trim();
  const secret = bypassSecret();
  if (!secret) {
    return NextResponse.json({ ok: false, error: "Master bypass is not configured" }, { status: 409, headers: NO_STORE });
  }
  if (!acceptMasterKey(key)) {
    await new Promise((resolve) => setTimeout(resolve, 400));
    return NextResponse.json({ ok: false, error: "That key does not open the desk." }, { status: 401, headers: NO_STORE });
  }

  const unlock = body.unlock === true;
  const response = NextResponse.json({ ok: true }, { headers: NO_STORE });
  attachMasterDeskSessionCookie(response, unlock ? MASTER_UNLOCK_MAX_AGE_SECONDS : undefined);
  return response;
}