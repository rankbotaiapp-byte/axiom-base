import { NextResponse } from "next/server";
import { z } from "zod";
import { DEFAULT_PLATFORM_GUARDRAILS } from "@/lib/zernio-guards";
import { publicJsonError } from "@/lib/axiom/public-api-error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PatchSchema = z.object({
  allowNewZernioProfiles: z.boolean().optional(),
  allowOutboundSocialPublish: z.boolean().optional(),
  maxFundedSocialTenants: z.number().int().min(1).max(500).optional(),
  key: z.enum(["allowNewZernioProfiles", "allowOutboundSocialPublish"]).optional(),
  enabled: z.boolean().optional(),
});

export async function GET(): Promise<Response> {
  try {
    const { fetchPlatformGuardrails } = await import("@/lib/axiom/tenant-social-billing.server");
    const guardrails = await fetchPlatformGuardrails();
    return NextResponse.json({ ok: true, guardrails });
  } catch {
    return NextResponse.json({ ok: true, guardrails: DEFAULT_PLATFORM_GUARDRAILS, fallback: true });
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
    const parsed = PatchSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "Invalid guardrails payload." }, { status: 400 });
    }
    const body = parsed.data;
    const patch: Partial<typeof DEFAULT_PLATFORM_GUARDRAILS> = {};
    if (typeof body.allowNewZernioProfiles === "boolean") patch.allowNewZernioProfiles = body.allowNewZernioProfiles;
    if (typeof body.allowOutboundSocialPublish === "boolean") {
      patch.allowOutboundSocialPublish = body.allowOutboundSocialPublish;
    }
    if (typeof body.maxFundedSocialTenants === "number") patch.maxFundedSocialTenants = body.maxFundedSocialTenants;
    if (body.key === "allowNewZernioProfiles" && typeof body.enabled === "boolean") {
      patch.allowNewZernioProfiles = body.enabled;
    }
    if (body.key === "allowOutboundSocialPublish" && typeof body.enabled === "boolean") {
      patch.allowOutboundSocialPublish = body.enabled;
    }
    if (!Object.keys(patch).length) {
      return NextResponse.json({ ok: false, error: "No guardrails to update." }, { status: 400 });
    }
    const { writePlatformGuardrails } = await import("@/lib/axiom/tenant-social-billing.server");
    const guardrails = await writePlatformGuardrails(patch);
    return NextResponse.json({ ok: true, guardrails });
  } catch (err) {
    return publicJsonError(err, "Could not save platform guardrails");
  }
}