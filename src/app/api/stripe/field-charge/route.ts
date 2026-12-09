import { NextResponse } from "next/server";
import { z } from "zod";
import { createFieldCharge } from "@/lib/axiom/field-charge.server";
import { stripeConfigured } from "@/lib/axiom/payments.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({
  shopSlug: z.string().min(2).max(80),
  amountDollars: z.number().positive().max(50_000),
  description: z.string().min(1).max(200),
  customerPhone: z.string().max(24).optional(),
  customerName: z.string().max(80).optional(),
  sendSms: z.boolean().optional(),
  origin: z.string().url().optional(),
});

/** POST — Connect checkout for field / tap-to-pay style charges (+ optional SMS pay link). */
export async function POST(request: Request) {
  try {
    if (!stripeConfigured()) {
      return NextResponse.json({ ok: false, error: "Stripe is not configured." }, { status: 503 });
    }
    const json = (await request.json()) as unknown;
    const parsed = bodySchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: "Invalid field charge request.", details: parsed.error.flatten() },
        { status: 400 },
      );
    }
    const { shopSlug, amountDollars, description, customerPhone, customerName, sendSms, origin } = parsed.data;
    const amountCents = Math.round(amountDollars * 100);
    const result = await createFieldCharge({
      shopSlug,
      amountCents,
      description,
      customerPhone,
      customerName,
      sendSms: Boolean(sendSms),
      origin,
    });
    return NextResponse.json({ ...result });
  } catch (err) {
    const error = err instanceof Error ? err.message : "Field charge failed.";
    const status = /unknown shop/i.test(error) ? 404 : /connect stripe/i.test(error) ? 400 : 502;
    console.error("[stripe/field-charge]", error);
    return NextResponse.json({ ok: false, error }, { status });
  }
}