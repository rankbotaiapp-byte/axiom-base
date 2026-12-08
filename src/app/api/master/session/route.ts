import { NextResponse } from "next/server";
import { bypassConfigured } from "@/lib/axiom/master-bypass.server";
import { failClosedMasterSession } from "@/lib/axiom/master-session-response";
import { clearMasterDeskSessionCookie, resolveMasterSessionGet } from "@/lib/axiom/master-session.server";
import { postMasterSessionFast } from "@/lib/axiom/master-session-fast.server";
import { setAmbientRequest } from "@/lib/tanstack-start-server-shim";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const preferredRegion = "pdx1";

const NO_STORE = { "cache-control": "no-store" };

export async function GET(request: Request) {
  setAmbientRequest(request);
  try {
    return await resolveMasterSessionGet(request);
  } catch (err) {
    return failClosedMasterSession(err, bypassConfigured());
  }
}

/** Claim the desk with MASTER_ADMIN_BYPASS_KEY — constant-time compare, no DB. */
export async function POST(request: Request) {
  setAmbientRequest(request);
  try {
    return await postMasterSessionFast(request);
  } catch {
    return NextResponse.json({ ok: false, error: "Session claim failed" }, { status: 500, headers: NO_STORE });
  }
}

/** Clear the HttpOnly desk pass so the owner can lock the desk from the HUD. */
export async function DELETE(request: Request) {
  setAmbientRequest(request);
  const response = NextResponse.json({ ok: true, locked: true }, { headers: NO_STORE });
  clearMasterDeskSessionCookie(response);
  return response;
}
