import "server-only";
import { getSql } from "@/lib/db";
import { newId } from "@/lib/utils";
import { customerQuoteSms } from "./closed-job";
import { createConnectCheckout, requestOrigin, stripeConfigured } from "./payments.server";
import { parseOutreachMode } from "./outreach-queue";
import { env } from "@/lib/env.server";
import { isReserved555Number } from "./demand-radar";
import { sendSms } from "./twilio-booking.server";
import { appendMessagingNotice } from "./legal-notices";

type ShopRow = { id: string; slug: string; name: string };

async function shopBySlug(slug: string): Promise<ShopRow | null> {
  const sql = await getSql();
  const rows = await sql<ShopRow>`
    select id, slug, name from shops where slug = ${slug.trim().toLowerCase()} limit 1
  `;
  return rows[0] ?? null;
}

async function smsPaymentLink(to: string, body: string, shop: ShopRow, kind: string): Promise<boolean> {
  if (isReserved555Number(to)) return false;
  const mode = parseOutreachMode(env("OUTREACH_MODE"));
  if (mode !== "live") return false;
  const text = appendMessagingNotice(body, "sms");
  const sent = await sendSms(to, text);
  if (!sent.ok) {
    console.error("[field-charge] sms", kind, sent.detail.slice(0, 120));
    return false;
  }
  return true;
}

export type FieldChargeResult = {
  ok: true;
  checkoutUrl: string;
  quoteId: string;
  appointmentId: string;
  smsSent: boolean;
};

export async function createFieldCharge(input: {
  shopSlug: string;
  amountCents: number;
  description: string;
  customerPhone?: string;
  customerName?: string;
  sendSms?: boolean;
  origin?: string;
}): Promise<FieldChargeResult> {
  if (!stripeConfigured()) throw new Error("Stripe is not configured.");
  const shop = await shopBySlug(input.shopSlug);
  if (!shop) throw new Error("Unknown shop.");
  const amountCents = Math.max(50, Math.round(input.amountCents));
  const sql = await getSql();
  const billing = await sql<{ stripe_account_id: string | null; stripe_charges_enabled: boolean | null }>`
    select stripe_account_id, stripe_charges_enabled from shop_billing where shop_id = ${shop.id} limit 1
  `;
  const destination = billing[0]?.stripe_account_id;
  if (!destination || !billing[0]?.stripe_charges_enabled) {
    throw new Error("Connect Stripe and enable charges before collecting payments.");
  }
  const appointmentId = newId("apt");
  const quoteId = newId("qte");
  const origin = (input.origin || requestOrigin()).replace(/\/$/, "");
  const quoteUrl = `${origin}/q/${quoteId}`;
  const serviceName = input.description.trim().slice(0, 120) || "Field payment";
  const session = await createConnectCheckout({
    destination,
    amountCents,
    serviceName,
    shopId: shop.id,
    appointmentId,
    shopSlug: shop.slug,
    successUrl: `${quoteUrl}?paid=1`,
    cancelUrl: `${quoteUrl}?canceled=1`,
  });
  const customerPhone = (input.customerPhone || "").trim();
  const customerName = (input.customerName || "Customer").trim().slice(0, 80);
  await sql`
    insert into appointments (
      id, shop_id, customer_name, customer_phone, starts_at, status, payment_status, payment_cents
    ) values (
      ${appointmentId}, ${shop.id}, ${customerName}, ${customerPhone},
      ${new Date().toISOString()}, ${"completed"}, ${"unpaid"}, ${amountCents}
    )
  `.catch(() => undefined);
  await sql`
    insert into shop_quotes (
      id, shop_id, appointment_id, customer_phone, customer_name, description,
      total_cents, deposit_cents, stripe_session_id, stripe_checkout_url, status
    ) values (
      ${quoteId}, ${shop.id}, ${appointmentId}, ${customerPhone}, ${customerName},
      ${serviceName}, ${amountCents}, ${amountCents}, ${session.id}, ${session.url}, ${"sent"}
    )
  `.catch(() => undefined);

  let smsSent = false;
  if (input.sendSms && customerPhone) {
    smsSent = await smsPaymentLink(
      customerPhone,
      customerQuoteSms({
        shopName: shop.name,
        amountCents,
        description: serviceName,
        quoteUrl: session.url,
      }),
      shop,
      "field_payment_link",
    );
  }

  return {
    ok: true,
    checkoutUrl: session.url,
    quoteId,
    appointmentId,
    smsSent,
  };
}