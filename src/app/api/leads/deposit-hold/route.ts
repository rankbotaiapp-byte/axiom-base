import { NextResponse } from "next/server";
import { z } from "zod";
import { newId } from "@/lib/utils";
import { honorSimulatedBooking } from "@/lib/axiom/booking-simulation";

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

  try {
    const { getSql } = await import("@/lib/db");
    const { resolveShopIdBySlug } = await import("@/lib/axiom/lifecycle.server");
    const { createConnectCheckout, requestOrigin } = await import("@/lib/axiom/payments.server");
    const sql = await getSql();
    const shop = await resolveShopIdBySlug(body.slug);
    if (!shop) return NextResponse.json({ ok: false, available: false }, { status: 404 });

    const billing = await sql<{ stripe_account_id: string | null; stripe_charges_enabled: boolean | null }>`
      select stripe_account_id, stripe_charges_enabled from shop_billing where shop_id = ${shop.id} limit 1
    `;
    const destination = billing[0]?.stripe_account_id;
    if (!destination || !billing[0]?.stripe_charges_enabled) {
      return NextResponse.json({ ok: true, available: false, reason: "connect_not_ready" });
    }

    const lead = await sql<{ contact_phone: string; contact_name: string }>`
      select contact_phone, contact_name from consumer_leads where id = ${body.leadId}::uuid limit 1
    `;
    if (!lead[0]) return NextResponse.json({ ok: false, error: "Lead not found." }, { status: 404 });

    const appointmentId = newId("apt");
    const depositCents = 5000;
    const origin = requestOrigin().replace(/\/$/, "");
    const successUrl = `${origin}/t/${encodeURIComponent(body.slug)}?deposit=ok`;
    const cancelUrl = `${origin}/t/${encodeURIComponent(body.slug)}?deposit=cancel`;

    const session = await createConnectCheckout({
      destination,
      amountCents: depositCents,
      serviceName: "Priority dispatch deposit hold",
      shopId: shop.id,
      appointmentId,
      shopSlug: body.slug,
      successUrl,
      cancelUrl,
    });

    await sql`
      insert into appointments (
        id, shop_id, customer_name, customer_phone, starts_at, status, payment_status, payment_cents, is_simulated
      ) values (
        ${appointmentId}, ${shop.id}, ${lead[0].contact_name}, ${lead[0].contact_phone},
        ${new Date(Date.now() + 24 * 3600_000).toISOString()},
        'pending', 'unpaid', ${depositCents}, false
      )
    `.catch(() => undefined);

    return NextResponse.json({
      ok: true,
      available: true,
      checkoutUrl: session.url,
      depositCents,
    });
  } catch {
    return NextResponse.json({ ok: false, error: "Deposit checkout unavailable." }, { status: 502 });
  }
}