import { NextResponse } from "next/server";
import { z } from "zod";
import { parseFunnelEvent, PUBLIC_FUNNEL_EVENTS } from "@/lib/axiom/growth-engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BodySchema = z.object({
  leadId: z.string().min(4).max(80),
  event: z.enum(["clicked", "dwell_ms", "help_sim_used", "checkout_opened"]),
  scope: z.string().max(80).optional(),
  tileId: z.string().max(80).optional(),
  sheetId: z.string().max(40).optional(),
  collageHash: z.string().max(80).optional(),
  dwellMs: z.number().int().min(0).max(600_000).optional(),
  reason: z.string().max(40).optional(),
});

export async function POST(request: Request): Promise<Response> {
  const { readAutopilotSwitches } = await import("@/lib/axiom/autopilot-switches.server");
  const { switches } = await readAutopilotSwitches();
  if (!switches.concierge_widget) {
    return NextResponse.json({ ok: true, skipped: true });
  }

  const raw = await request.json().catch(() => null);
  const parsed = BodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Invalid engagement payload." }, { status: 400 });
  }
  const body = parsed.data;
  const event = parseFunnelEvent(body.event);
  if (!event || !(PUBLIC_FUNNEL_EVENTS as readonly string[]).includes(event)) {
    return NextResponse.json({ ok: false, error: "Event not allowed." }, { status: 403 });
  }

  if (body.tileId) {
    const { recordCollageEngagement } = await import("@/lib/axiom/collage-studio.server");
    await recordCollageEngagement({
      leadId: body.leadId,
      tileId: body.tileId,
      sheetId: body.sheetId,
      collageHash: body.collageHash,
      dwellMs: body.dwellMs,
    });
    return NextResponse.json({ ok: true });
  }

  const { recordFunnelEvent } = await import("@/lib/axiom/growth-engine.server");
  await recordFunnelEvent({
    leadId: body.leadId,
    event,
    trade: body.scope || "concierge",
    dwellMs: body.dwellMs ?? 0,
    meta: {
      source: "concierge",
      reason: body.reason || "",
    },
  });
  return NextResponse.json({ ok: true });
}