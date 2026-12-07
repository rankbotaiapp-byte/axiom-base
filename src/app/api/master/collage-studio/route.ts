import { NextResponse } from "next/server";
import { z } from "zod";
import { publicJsonError } from "@/lib/axiom/public-api-error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const AssignSchema = z.object({
  action: z.enum(["assign", "approve"]),
  targetKind: z.enum(["web_presence", "tenant"]),
  tenantSlug: z.string().max(80).optional(),
  ledgerSlug: z.string().max(80).optional(),
  niche: z.string().max(40).optional(),
  sheetId: z.string().max(40).optional(),
  tileId: z.string().max(80).optional(),
  slotCount: z.number().int().min(1).max(7).optional(),
  approveSlug: z.string().max(80).optional(),
  approvalToken: z.string().max(120).optional(),
  postIds: z.array(z.string().max(80)).max(12).optional(),
});

export async function GET(request: Request): Promise<Response> {
  try {
    const { assertAutopilotDesk } = await import("@/lib/axiom/autopilot.server");
    await assertAutopilotDesk(request);
    const { readCollageStudioDesk } = await import("@/lib/axiom/collage-studio.server");
    return NextResponse.json(await readCollageStudioDesk(request));
  } catch (err) {
    return publicJsonError(err, "Collage studio unavailable");
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const { assertAutopilotDesk } = await import("@/lib/axiom/autopilot.server");
    await assertAutopilotDesk(request);
    const raw = await request.json().catch(() => null);
    const parsed = AssignSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "Invalid collage studio action." }, { status: 400 });
    }
    const body = parsed.data;
  if (body.action === "approve") {
    const slug = (body.approveSlug || body.tenantSlug || body.ledgerSlug || "").trim();
    if (!slug) {
      return NextResponse.json({ ok: false, error: "approveSlug required." }, { status: 400 });
    }
    const { approveCollagePosts } = await import("@/lib/axiom/collage-studio.server");
    const result = await approveCollagePosts({
      shopSlug: slug,
      token: body.approvalToken,
      postIds: body.postIds,
    });
    return NextResponse.json({ ok: true, ...result });
  }

    const target =
      body.targetKind === "web_presence"
        ? ({ kind: "web_presence", label: "rankbotapp.com" } as const)
        : ({ kind: "tenant", slug: (body.tenantSlug || "").trim(), label: body.tenantSlug || "" } as const);
    if (target.kind === "tenant" && !target.slug) {
      return NextResponse.json({ ok: false, error: "tenantSlug required." }, { status: 400 });
    }
    const { requireAutopilotSwitch } = await import("@/lib/axiom/autopilot-switches.server");
    if (body.targetKind === "web_presence") {
      const brandGate = await requireAutopilotSwitch("axiom_brand_autopilot");
      if (!brandGate.ok) {
        return NextResponse.json(
          { ok: false, error: "Axiom brand Autopilot is off on the master switchboard." },
          { status: 403 },
        );
      }
    }
    const cropGate = await requireAutopilotSwitch("collage_auto_crop");
    if (!cropGate.ok) {
      return NextResponse.json(
        { ok: false, error: "Collage tile picker is off on the master switchboard." },
        { status: 403 },
      );
    }
    const { assignCollageAutopilot } = await import("@/lib/axiom/collage-studio.server");
    const result = await assignCollageAutopilot({
      request,
      target,
      ledgerSlug: body.ledgerSlug,
      tenantSlug: body.tenantSlug,
      niche: body.niche,
      sheetId: body.sheetId,
      tileId: body.tileId,
      slotCount: body.slotCount,
    });
    if (result.error) {
      return NextResponse.json({ ok: false, error: result.error, ...result }, { status: 422 });
    }
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return publicJsonError(err, "Collage studio action failed");
  }
}