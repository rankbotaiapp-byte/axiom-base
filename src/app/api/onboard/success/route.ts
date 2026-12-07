import { NextResponse } from "next/server";
import { isCheckoutSessionId } from "@/lib/axiom/onboard-success";
import { setAmbientRequest } from "@/lib/tanstack-start-server-shim";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };

export async function GET(request: Request) {
  setAmbientRequest(request);
  try {
    const sessionId = new URL(request.url).searchParams.get("session_id")?.trim() ?? "";
    if (!isCheckoutSessionId(sessionId)) {
      return NextResponse.json({ error: "Invalid checkout session." }, { status: 400, headers: NO_STORE });
    }
    const { readOnboardSuccessPage } = await import("@/lib/axiom/onboard-success.server");
    const page = await readOnboardSuccessPage(sessionId);
    return NextResponse.json(page, { headers: NO_STORE });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Checkout session could not be confirmed.";
    const status =
      err && typeof err === "object" && "status" in err && typeof (err as { status?: number }).status === "number"
        ? (err as { status: number }).status
        : 500;
    return NextResponse.json({ error: message }, { status, headers: NO_STORE });
  }
}