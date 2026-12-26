import { NextResponse } from "next/server";
import { z } from "zod";
import { AUTOPILOT_SWITCH_KEYS, isAutopilotSwitchKey } from "@/lib/axiom/autopilot-switches";
import { publicJsonError } from "@/lib/axiom/public-api-error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PostSchema = z.object({
  switches: z.record(z.boolean()).optional(),
  key: z.string().max(40).optional(),
  enabled: z.boolean().optional(),
});

export async function GET(): Promise<Response> {
  const { parseOutreachMode } = await import("@/lib/axiom/outreach-queue");
  const { parseSocialPublishMode } = await import("@/lib/axiom/social-publish-mode");
  const outreachMode = parseOutreachMode(process.env.OUTREACH_MODE);
  const socialPublishMode = parseSocialPublishMode(process.env.SOCIAL_PUBLISH_MODE);
  const gates = {
    outreachMode,
    socialPublishMode,
    simulation: outreachMode !== "live",
    channelPermissionDefaults: { owner_granted: false, autopilot_enabled: false },
  };
  try {
    const { readAutopilotSwitches } = await import("@/lib/axiom/autopilot-switches.server");
    const { switches, updatedAt } = await readAutopilotSwitches();
    return NextResponse.json({ ok: true, switches, updatedAt, ...gates });
  } catch {
    const { DEFAULT_AUTOPILOT_SWITCHES } = await import("@/lib/axiom/autopilot-switches");
    return NextResponse.json({
      ok: true,
      switches: DEFAULT_AUTOPILOT_SWITCHES,
      updatedAt: null,
      fallback: true,
      ...gates,
    });
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const { requestHasMasterBypass } = await import("@/lib/axiom/master-bypass.server");
    if (!requestHasMasterBypass(request)) {
      const { assertAutopilotDesk } = await import("@/lib/axiom/autopilot.server");
      await assertAutopilotDesk(request);
    }
    const raw = await request.json().catch(() => null);
    const parsed = PostSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "Invalid switch payload." }, { status: 400 });
    }
    const body = parsed.data;
    const patch: Partial<Record<(typeof AUTOPILOT_SWITCH_KEYS)[number], boolean>> = {};

    if (body.key && isAutopilotSwitchKey(body.key) && typeof body.enabled === "boolean") {
      patch[body.key] = body.enabled;
    }
    if (body.switches) {
      for (const [key, value] of Object.entries(body.switches)) {
        if (isAutopilotSwitchKey(key) && typeof value === "boolean") patch[key] = value;
      }
    }
    if (!Object.keys(patch).length) {
      return NextResponse.json({ ok: false, error: "No valid switches to update." }, { status: 400 });
    }

    const { writeAutopilotSwitches } = await import("@/lib/axiom/autopilot-switches.server");
    const { switches, updatedAt } = await writeAutopilotSwitches(patch);
    return NextResponse.json({ ok: true, switches, updatedAt });
  } catch (err) {
    return publicJsonError(err, "Could not save switches");
  }
}