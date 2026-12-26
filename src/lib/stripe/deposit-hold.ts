/**
 * Storefront job-lead priority deposit: authorize now, capture later (manual capture).
 * Uses Connect destination charges + Gear Guardian 1.5% application fee.
 */
import { stampCheckoutSessionShare } from "./connect-fee";

export const JOB_LEAD_DEPOSIT_HOLD_CENTS = 5000;

export type DepositHoldCheckoutOpts = {
  destination: string;
  amountCents: number;
  feeCents: number;
  serviceName: string;
  shopId: string;
  appointmentId: string;
  leadId: string;
  shopSlug: string;
  successUrl: string;
  cancelUrl: string;
  tenantSlug?: string;
  situationTag?: string;
  channel?: string;
  campaignId?: string;
};

function clipMeta(value: string | undefined, max: number): string {
  return String(value ?? "")
    .trim()
    .slice(0, max);
}

function stampAttributionMetadata(params: URLSearchParams, opts: DepositHoldCheckoutOpts, metaPrefix = "metadata"): void {
  const tenant = clipMeta(opts.tenantSlug ?? opts.shopSlug, 80);
  const situation = clipMeta(opts.situationTag, 80);
  const channel = clipMeta(opts.channel, 40);
  const campaign = clipMeta(opts.campaignId, 80);
  if (tenant) params.set(`${metaPrefix}[tenant_slug]`, tenant);
  if (situation) params.set(`${metaPrefix}[situation_tag]`, situation);
  if (channel) params.set(`${metaPrefix}[channel]`, channel);
  if (campaign) params.set(`${metaPrefix}[campaign_id]`, campaign);
}

/** Build Stripe Checkout Session form body for a Connect manual-capture deposit hold. */
export function buildDepositHoldCheckoutParams(opts: DepositHoldCheckoutOpts): URLSearchParams {
  const params = new URLSearchParams({
    mode: "payment",
    success_url: opts.successUrl,
    cancel_url: opts.cancelUrl,
    client_reference_id: opts.appointmentId,
    "payment_intent_data[capture_method]": "manual",
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": "usd",
    "line_items[0][price_data][unit_amount]": String(opts.amountCents),
    "line_items[0][price_data][product_data][name]": opts.serviceName.slice(0, 120),
    "metadata[kind]": "deposit_hold",
    "metadata[shop_id]": opts.shopId,
    "metadata[appointment_id]": opts.appointmentId,
    "metadata[lead_id]": opts.leadId,
    "metadata[shop_slug]": opts.shopSlug,
    "payment_intent_data[metadata][kind]": "deposit_hold",
    "payment_intent_data[metadata][shop_id]": opts.shopId,
    "payment_intent_data[metadata][appointment_id]": opts.appointmentId,
    "payment_intent_data[metadata][lead_id]": opts.leadId,
    "payment_intent_data[metadata][shop_slug]": opts.shopSlug,
  });
  stampAttributionMetadata(params, opts, "metadata");
  stampAttributionMetadata(params, opts, "payment_intent_data[metadata]");
  stampCheckoutSessionShare(params, {
    destination: opts.destination,
    amountCents: opts.amountCents,
    feeCents: opts.feeCents,
  });
  return params;
}

/** True for Stripe-hosted Checkout URLs returned in test or live mode. */
export function isStripeCheckoutUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname;
    return host === "checkout.stripe.com" || host.endsWith(".checkout.stripe.com");
  } catch {
    return false;
  }
}