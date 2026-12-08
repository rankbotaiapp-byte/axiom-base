import { NextResponse } from "next/server";
import { evaluateMasterCopilotQueue } from "@/lib/axiom/master-copilot";
import { publicJsonError } from "@/lib/axiom/public-api-error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    const attached = await deskAttached(request);
    const { loadMasterCopilotState } = await import("@/lib/axiom/master-copilot-permission.server");
    const state = await loadMasterCopilotState(attached);
    const queue = evaluateMasterCopilotQueue(state);
    return NextResponse.json({ ok: true, state, queue });
  } catch (err) {
    return publicJsonError(err, "Could not load copilot queue");
  }
}

async function deskAttached(request: Request): Promise<boolean> {
  const { requestHasMasterBypass } = await import("@/lib/axiom/master-bypass.server");
  if (requestHasMasterBypass(request)) return true;
  try {
    const { assertAutopilotDesk } = await import("@/lib/axiom/autopilot.server");
    await assertAutopilotDesk(request);
    return true;
  } catch {
    return false;
  }
}