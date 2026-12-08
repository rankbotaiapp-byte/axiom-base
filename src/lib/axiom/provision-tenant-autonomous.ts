/** Pure helpers for checkout-time autonomous tenant provisioning. */

import { isCheckoutSessionId } from "./onboard-success.ts";
import { shopLaunchWizardHref } from "./launch-wizard.ts";

export type CheckoutProvisionMeta = {
  kind: string;
  shopSlug: string;
  businessName: string;
  niche: string;
  city: string;
  state: string;
  phone: string;
  email: string;
  userId: string;
};

export function autonomousProvisionEventId(stripeSessionId: string): string {
  const key = stripeSessionId.replace(/[^a-zA-Z0-9_]/g, "").slice(0, 64);
  return `autoprov_${key || "unknown"}`.slice(0, 80);
}

export function parseCheckoutProvisionMeta(
  meta: Record<string, string>,
  fallbackSlug: string,
): CheckoutProvisionMeta {
  const shopSlug = (meta.shop_slug || meta.lead_slug || meta.slug || fallbackSlug || "").trim().toLowerCase();
  return {
    kind: (meta.kind || "").trim(),
    shopSlug,
    businessName: (meta.business_name || meta.shop_name || "").trim(),
    niche: (meta.niche || meta.trade_type || meta.selected_trade || "contractor").trim(),
    city: (meta.city || "").trim(),
    state: (meta.state || "OR").trim().toUpperCase().slice(0, 2) || "OR",
    phone: (meta.phone || "").trim(),
    email: (meta.email || "").trim(),
    userId: (meta.user_id || "").trim(),
  };
}

export function launchPathAfterProvision(slug: string, stripeSessionId: string): string {
  const session = isCheckoutSessionId(stripeSessionId) ? stripeSessionId : undefined;
  return shopLaunchWizardHref(slug, { sessionId: session });
}