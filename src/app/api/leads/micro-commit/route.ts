import { NextResponse } from "next/server";
import { z } from "zod";
import { honorSimulatedBooking } from "@/lib/axiom/booking-simulation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BodySchema = z.object({
  slug: z.string().min(1).max(80),
  tenantId: z.string().min(1).max(80).optional(),
  mode: z.enum(["instant-booking", "quote-request", "hybrid-dispatch"]).default("hybrid-dispatch"),
  phone: z.string().min(7).max(28),
  issue: z.string().min(3).max(400),
  zipOrCity: z.string().min(2).max(80),
  isSimulated: z.boolean().optional(),
  preferredEmployeeId: z.string().max(80).optional(),
  preferredEmployeeName: z.string().max(80).optional(),
  attribution: z.record(z.string(), z.string()).optional(),
  utm_source: z.string().max(80).optional(),
  utm_medium: z.string().max(80).optional(),
  utm_campaign: z.string().max(80).optional(),
  tile_id: z.string().max(80).optional(),
  collage_hash: z.string().max(120).optional(),
  post_id: z.string().max(80).optional(),
  service: z.string().max(80).optional(),
});

export async function POST(request: Request) {
  const raw = await request.json().catch(() => null);
  const parsed = BodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Add phone, issue, and ZIP or city." }, { status: 400 });
  }
  const body = parsed.data;
  const { hasMasterBypass } = await import("@/lib/axiom/autopilot.server");
  const isSimulated = honorSimulatedBooking({
    masterAttached: hasMasterBypass(request),
    clientFlag: body.isSimulated === true,
  });
  const idempotencyKey = (request.headers.get("idempotency-key") || "").trim().slice(0, 120);

  try {
    const { assertHostedDatabaseLive, getSql } = await import("@/lib/db");
    await assertHostedDatabaseLive();
    const { destinationSuppressed } = await import("@/lib/axiom/outreach-suppression.server");
    const sql = await getSql();
    if (
      await destinationSuppressed(sql, {
        leadSlug: body.slug,
        phone: body.phone.trim(),
        email: "",
      })
    ) {
      return NextResponse.json({ ok: false, error: "This number cannot receive texts." }, { status: 400 });
    }
    const { resolveShopIdBySlug } = await import("@/lib/axiom/lifecycle.server");
    const {
      persistMicroCommitStep1,
      fireContractorJobLeadSms,
    } = await import("@/lib/axiom/storefront-job-lead.server");
    const shop = await resolveShopIdBySlug(body.slug);
    const { storefrontAttributionToIntakeAnswers } = await import("@/lib/axiom/storefront-attribution");
    const attributionFromBody = body.attribution ?? {};
    const attributionAnswers = storefrontAttributionToIntakeAnswers({
      utmSource: body.utm_source ?? attributionFromBody.utm_source ?? "",
      utmMedium: body.utm_medium ?? attributionFromBody.utm_medium ?? "",
      utmCampaign: body.utm_campaign ?? attributionFromBody.utm_campaign ?? "",
      tileId: body.tile_id ?? attributionFromBody.tile_id ?? "",
      collageHash: body.collage_hash ?? attributionFromBody.collage_hash ?? "",
      postId: body.post_id ?? attributionFromBody.post_id ?? "",
      service: body.service ?? attributionFromBody.service ?? "",
      bookHref: attributionFromBody.funnel_book_href ?? "",
    });
    const stored = await persistMicroCommitStep1({
      shopId: shop?.id ?? null,
      slug: body.slug,
      phone: body.phone.trim(),
      issue: body.issue.trim(),
      zipOrCity: body.zipOrCity.trim(),
      mode: body.mode,
      isSimulated,
      idempotencyKey,
      preferredEmployeeId: body.preferredEmployeeId,
      preferredEmployeeName: body.preferredEmployeeName,
      attributionAnswers,
    });
    if (!stored.leadId) {
      return NextResponse.json({ ok: false, error: "Could not persist your request. Try again." }, { status: 503 });
    }
    if (shop && !isSimulated && !stored.duplicate) {
      await fireContractorJobLeadSms({
        shopId: shop.id,
        shopName: shop.name,
        slug: body.slug,
        guestPhone: body.phone.trim(),
        guestName: "",
        city: body.zipOrCity.trim(),
        issueSummary: body.issue.trim(),
        timeWindow: "Pending — pick a window",
        claimToken: stored.claimToken,
        isSimulated,
      }).catch(() => ({ sent: false }));
    }
    return NextResponse.json({
      ok: true,
      leadId: stored.leadId,
      claimToken: stored.claimToken,
      step: 1,
      job_lead_status: "pending_slot",
      duplicate: stored.duplicate || undefined,
      is_simulated: isSimulated,
    });
  } catch (err) {
    const { SessionProbeError } = await import("@/lib/auth/desk-budget");
    if (err instanceof SessionProbeError) {
      return NextResponse.json({ ok: false, error: "Could not persist your request. Try again." }, { status: 503 });
    }
    return NextResponse.json({ ok: false, error: "Could not save your request. Try again." }, { status: 502 });
  }
}