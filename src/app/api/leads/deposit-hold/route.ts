import { NextResponse } from "next/server";
import { z } from "zod";
import { honorSimulatedBooking } from "@/lib/axiom/booking-simulation";
import { createJobLeadDepositHold } from "@/lib/axiom/storefront-job-lead.server";
import { requestOrigin } from "@/lib/axiom/payments.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BodySchema = z.object({
  slug: z.string().min(1).max(80),
  leadId: z.string().min(1).max(80),
  isSimulated: z.boolean().optional(),
});

/** Optional Connect deposit to jump the line — does not trigger SaaS trial graduation. */
export async function POST(request: Request) {
  const raw = await request.json().catch(() => null);
  const parsed = BodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Missing lead." }, { status: 400 });
  }
  const body = parsed.data;
  const { hasMasterBypass } = await import("@/lib/axiom/autopilot.server");
  if (
    honorSimulatedBooking({
      masterAttached: hasMasterBypass(request),
      clientFlag: body.isSimulated === true,
    })
  ) {
    return NextResponse.json({ ok: false, available: false, reason: "simulated" });
  }

  const origin = requestOrigin();
  const result = await createJobLeadDepositHold({
    slug: body.slug,
    leadId: body.leadId,
    origin,
  });

  if (!result.ok) {
    const status =
      result.code === "not_found" || result.code === "lead_not_found"
        ? 404
        : result.code === "appointment_persist_failed"
          ? 503
          : 400;
    return NextResponse.json({ ok: false, error: result.error, code: result.code }, { status });
  }
  if (!result.available) {
    return NextResponse.json({ ok: true, available: false, reason: result.reason });
  }
  return NextResponse.json({
    ok: true,
    available: true,
    checkoutUrl: result.checkoutUrl,
    sessionId: result.sessionId,
    depositCents: result.depositCents,
  });
}