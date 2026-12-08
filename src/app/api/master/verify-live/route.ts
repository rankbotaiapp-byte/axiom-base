import { NextResponse } from "next/server";
import { publicJsonError } from "@/lib/axiom/public-api-error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  try {
    const { requestHasMasterBypass } = await import("@/lib/axiom/master-bypass.server");
    if (!requestHasMasterBypass(request)) {
      const { assertAutopilotDesk } = await import("@/lib/axiom/autopilot.server");
      await assertAutopilotDesk(request);
    }
    const { runMasterVerifyLive } = await import("@/lib/axiom/master-copilot-permission.server");
    const result = await runMasterVerifyLive();
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return publicJsonError(err, "Verify-live failed");
  }
}