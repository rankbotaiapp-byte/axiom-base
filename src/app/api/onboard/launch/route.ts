import { NextResponse } from "next/server";
import { isCheckoutSessionId } from "@/lib/axiom/onboard-success";
import { setAmbientRequest } from "@/lib/tanstack-start-server-shim";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };

export async function POST(request: Request) {
  setAmbientRequest(request);
  try {
    const body = (await request.json().catch(() => null)) as {
      sessionId?: unknown;
      phone?: unknown;
      email?: unknown;
      sms?: unknown;
      emailChannel?: unknown;
      push?: unknown;
    } | null;
    const sessionId = String(body?.sessionId ?? "").trim();
    if (!isCheckoutSessionId(sessionId)) {
      return NextResponse.json({ error: "Invalid checkout session." }, { status: 400, headers: NO_STORE });
    }
    const { grantOnboardLaunchDesk } = await import("@/lib/axiom/onboard-success.server");
    const launched = await grantOnboardLaunchDesk({
      sessionId,
      phone: String(body?.phone ?? ""),
      email: String(body?.email ?? ""),
      sms: body?.sms === true,
      emailChannel: body?.emailChannel !== false,
      push: body?.push !== false,
    });
    return NextResponse.json(launched, { headers: NO_STORE });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Launch did not finish. Try again.";
    const status =
      err && typeof err === "object" && "status" in err && typeof (err as { status?: number }).status === "number"
        ? (err as { status: number }).status
        : 500;
    return NextResponse.json({ error: message }, { status, headers: NO_STORE });
  }
}