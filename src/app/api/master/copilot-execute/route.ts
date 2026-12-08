import { NextResponse } from "next/server";
import { z } from "zod";
import { isCopilotPermissionActionId } from "@/lib/axiom/master-copilot";
import { publicJsonError } from "@/lib/axiom/public-api-error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BodySchema = z.object({ actionId: z.string().max(64) });

export async function POST(request: Request): Promise<Response> {
  try {
    const { requestHasMasterBypass } = await import("@/lib/axiom/master-bypass.server");
    if (!requestHasMasterBypass(request)) {
      const { assertAutopilotDesk } = await import("@/lib/axiom/autopilot.server");
      await assertAutopilotDesk(request);
    }
    const raw = await request.json().catch(() => null);
    const parsed = BodySchema.safeParse(raw);
    if (!parsed.success || !isCopilotPermissionActionId(parsed.data.actionId)) {
      return NextResponse.json({ ok: false, error: "Invalid copilot action." }, { status: 400 });
    }
    const { executeCopilotPermissionAction } = await import("@/lib/axiom/master-copilot-permission.server");
    const result = await executeCopilotPermissionAction(parsed.data.actionId);
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return publicJsonError(err, "Copilot action failed");
  }
}