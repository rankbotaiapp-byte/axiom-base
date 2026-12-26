import { NextResponse } from "next/server";
import { z } from "zod";
import { honorSimulatedBooking } from "@/lib/axiom/booking-simulation";
import { JOB_LEAD_TIME_WINDOWS } from "@/lib/axiom/storefront-job-lead";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BodySchema = z.object({
  slug: z.string().min(1).max(80),
  leadId: z.string().min(1).max(80),
  timeWindow: z.enum([
    JOB_LEAD_TIME_WINDOWS[0],
    JOB_LEAD_TIME_WINDOWS[1],
    JOB_LEAD_TIME_WINDOWS[2],
  ]),
  triageRef: z.string().max(80).optional(),
  isSimulated: z.boolean().optional(),
});

export async function POST(request: Request) {
  const raw = await request.json().catch(() => null);
  const parsed = BodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Pick a time window." }, { status: 400 });
  }
  const body = parsed.data;
  const { hasMasterBypass } = await import("@/lib/axiom/autopilot.server");
  const isSimulated = honorSimulatedBooking({
    masterAttached: hasMasterBypass(request),
    clientFlag: body.isSimulated === true,
  });

  try {
    const { assertHostedDatabaseLive } = await import("@/lib/db");
    await assertHostedDatabaseLive();
    const { resolveShopIdBySlug, activateAfterFirstRealLead } = await import("@/lib/axiom/lifecycle.server");
    const { persistSlotLockStep2, fireContractorJobLeadSms } = await import("@/lib/axiom/storefront-job-lead.server");
    const shop = await resolveShopIdBySlug(body.slug);
    await persistSlotLockStep2({
      leadId: body.leadId,
      timeWindow: body.timeWindow,
      triageRef: body.triageRef,
      isSimulated,
    });
    if (shop && !isSimulated) {
      const { alertEmployeeDeskJobLead } = await import("@/lib/axiom/storefront-job-lead.server");
      await alertEmployeeDeskJobLead({
        shopId: shop.id,
        shopName: shop.name,
        leadId: body.leadId,
        timeWindow: body.timeWindow,
      }).catch(() => undefined);
    }
    if (shop && !isSimulated) {
      const { getSql } = await import("@/lib/db");
      const sql = await getSql();
      const rows = await sql<{ contact_phone: string; contact_meta: unknown }>`
        select contact_phone, contact_meta from consumer_leads where id = ${body.leadId}::uuid limit 1
      `;
      const meta = rows[0]?.contact_meta;
      const { parseJobLeadMeta } = await import("@/lib/axiom/storefront-job-lead");
      const job = parseJobLeadMeta(meta);
      await fireContractorJobLeadSms({
        shopId: shop.id,
        shopName: shop.name,
        slug: body.slug,
        guestPhone: rows[0]?.contact_phone || "",
        guestName: "",
        city: job.zip_or_city || "",
        issueSummary: job.issue_summary || "Service request",
        timeWindow: body.timeWindow,
        claimToken: job.claim_token || "",
        isSimulated,
      }).catch(() => ({ sent: false }));
      await activateAfterFirstRealLead(shop.id, { isSimulated: false }).catch(() => undefined);
    }
    return NextResponse.json({
      ok: true,
      leadId: body.leadId,
      step: 2,
      job_lead_status: "slot_locked",
      timeWindow: body.timeWindow,
      is_simulated: isSimulated,
    });
  } catch (err) {
    const { SessionProbeError } = await import("@/lib/auth/desk-budget");
    if (err instanceof SessionProbeError) {
      return NextResponse.json({ ok: false, error: "Could not lock that window. Try again." }, { status: 503 });
    }
    return NextResponse.json({ ok: false, error: "Could not lock that window. Try again." }, { status: 502 });
  }
}