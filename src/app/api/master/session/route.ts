import { NextResponse } from "next/server";
import { bypassConfigured, bypassSecret, acceptMasterKey } from "@/lib/axiom/master-bypass.server";
import { MASTER_UNLOCK_MAX_AGE_SECONDS } from "@/lib/axiom/master-owner";
import { failClosedMasterSession } from "@/lib/axiom/master-session-response";
import {
  attachMasterCookie,
  attachMasterDeskSessionCookie,
  clearMasterDeskSessionCookie,
  resolveMasterSessionGet,
} from "@/lib/axiom/master-session.server";
import {
  readMasterKeyFromRequest,
  requestHasMasterBypass,
  requestHasMasterCookie,
} from "@/lib/axiom/master-bypass.server";
import { setAmbientRequest } from "@/lib/tanstack-start-server-shim";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };

export async function GET(request: Request) {
  setAmbientRequest(request);
  try {
    return await resolveMasterSessionGet(request);
  } catch (err) {
    return failClosedMasterSession(err, bypassConfigured());
  }
}

/**
 * Claim the desk with MASTER_ADMIN_BYPASS_KEY. Pure HMAC: no database, no
 * telemetry, so it answers even while the pooler is slow.
 * `{ unlock: true }` (the `/master?unlock=<key>` bookmark) sets a 30-day pass.
 */
export async function POST(request: Request) {
  setAmbientRequest(request);
  try {
    if (requestHasMasterBypass(request)) {
      const response = NextResponse.json(
        {
          ok: true,
          attached: true,
          bypass: true,
          configured: true,
          access: "bypass",
          session: { ok: true },
          user: { ok: true },
        },
        { headers: NO_STORE },
      );
      if (!requestHasMasterCookie(request)) {
        attachMasterCookie(response, request, MASTER_UNLOCK_MAX_AGE_SECONDS);
      }
      return response;
    }

    const body = (await request.json().catch(() => ({}))) as { key?: unknown; unlock?: unknown };
    const key = String(body.key ?? readMasterKeyFromRequest(request)).trim();
    if (!bypassSecret()) {
      return NextResponse.json(
        { error: "Master bypass is not configured", session: null, user: null },
        { status: 409, headers: NO_STORE },
      );
    }
    if (!acceptMasterKey(key)) {
      await new Promise((resolve) => setTimeout(resolve, 400));
      return NextResponse.json(
        { error: "That key does not open the desk.", session: null, user: null },
        { status: 401, headers: NO_STORE },
      );
    }
    const unlock = body.unlock === true;
    const response = NextResponse.json(
      {
        ok: true,
        attached: true,
        bypass: true,
        configured: true,
        access: "bypass",
        session: { ok: true },
        user: { ok: true },
      },
      { headers: NO_STORE },
    );
    attachMasterDeskSessionCookie(response, unlock ? MASTER_UNLOCK_MAX_AGE_SECONDS : undefined);
    return response;
  } catch (err) {
    return failClosedMasterSession(err, bypassConfigured());
  }
}

/** Clear the HttpOnly desk pass so the owner can lock the desk from the HUD. */
export async function DELETE(request: Request) {
  setAmbientRequest(request);
  const response = NextResponse.json({ ok: true, locked: true }, { headers: NO_STORE });
  clearMasterDeskSessionCookie(response);
  return response;
}
