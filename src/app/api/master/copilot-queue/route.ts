import { NextResponse } from "next/server";
import { assertMasterDesk } from "@/lib/axiom/business-lookup.server";
import { evaluateMasterCopilotQueue } from "@/lib/axiom/master-copilot";
import { publicJsonError } from "@/lib/axiom/public-api-error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    await assertMasterDesk(request);
    const { loadMasterCopilotState } = await import("@/lib/axiom/master-copilot-permission.server");
    const state = await loadMasterCopilotState(true);
    const queue = evaluateMasterCopilotQueue(state);
    return NextResponse.json({ ok: true, state, queue });
  } catch (err) {
    return publicJsonError(err, "Could not load copilot queue");
  }
}
