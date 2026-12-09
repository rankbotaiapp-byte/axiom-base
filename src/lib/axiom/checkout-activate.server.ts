import "server-only";

import { getSql } from "@/lib/db";
import { resolvePublicAppOrigin } from "./public-app-url";
import { cleanShopSlug } from "./hydrate-storefront";
import { isReserved555Number } from "./demand-radar";
import { toE164 } from "./notify-target";
import { isPaidStorefrontUnlockSession } from "./unlock-welcome";
import { paymentIntentIdFrom, stripeFetch } from "./payments.server";
import { tenantAdminSessionValid } from "./tenant-admin-session.server";

type StripeSession = Record<string, unknown> & {
  id?: string;
  metadata?: Record<string, string> | null;
  payment_status?: string;
  amount_total?: number;
  payment_intent?: unknown;
  customer_email?: string | null;
};

export type CheckoutActivateResult = {
  sessionId: string;
  shopSlug: string;
  shopId: string;
  already: boolean;
  sms: { sent: boolean; reason: string };
};

export function checkoutActivationSms(input: {
  businessName: string;
  storefrontUrl: string;
  adminUrl: string;
}): string {
  const name = input.businessName.replace(/\s+/g, " ").trim() || "your shop";
  return [
    `Axiom is live for ${name}.`,
    `Storefront: ${input.storefrontUrl}`,
    `Admin desk: ${input.adminUrl}`,
    "Reply STOP to opt out. HELP for help.",
  ].join(" ");
}

export function tenantAdminPublicPath(slug: string): string {
  return `/t/${encodeURIComponent(cleanShopSlug(slug))}/admin`;
}

async function claimCheckoutActivateEvent(shopId: string, sessionId: string): Promise<boolean> {
  const sql = await getSql();
  const id = `checkout_activate_${sessionId}`.slice(0, 80);
  const rows = await sql<{ id: string }>`
    insert into shop_events (id, shop_id, type, payload)
    values (${id}, ${shopId}, ${"checkout_activated"}, ${JSON.stringify({ sessionId, at: new Date().toISOString() })})
    on conflict (id) do nothing
    returning id
  `.catch(() => [] as { id: string }[]);
  return Boolean(rows[0]?.id);
}

async function writeDashboardWelcomeNotice(input: {
  shopId: string;
  sessionId: string;
  businessName: string;
  storefrontUrl: string;
  adminUrl: string;
  smsDetail: string;
}): Promise<void> {
  const sql = await getSql();
  const id = `welcome_${input.sessionId}`.slice(0, 80);
  const subject = "Your storefront is live";
  const body = [
    `${input.businessName} is live on Axiom.`,
    `Share your storefront: ${input.storefrontUrl}`,
    `Open your admin desk: ${input.adminUrl}`,
    input.smsDetail ? `SMS: ${input.smsDetail}` : "",
  ]
    .filter(Boolean)
    .join("\n");
  await sql`
    insert into shop_notifications (
      id, shop_id, channel, kind, destination, subject, body, status, detail
    ) values (
      ${id},
      ${input.shopId},
      ${"inbox"},
      ${"inquiry"},
      ${"owner"},
      ${subject},
      ${body},
      ${"sent"},
      ${input.smsDetail.slice(0, 240)}
    )
    on conflict (id) do nothing
  `.catch(() => undefined);
}

async function sendActivationSms(input: {
  shopId: string;
  slug: string;
  ownerPhone?: string;
  businessName: string;
  smsConsent: boolean;
}): Promise<{ sent: boolean; reason: string }> {
  if (input.smsConsent === false) return { sent: false, reason: "no_consent" };
  const e164 = toE164(input.ownerPhone || "");
  if (!e164) return { sent: false, reason: "no_phone" };
  if (isReserved555Number(e164)) return { sent: false, reason: "reserved_555" };

  const origin = resolvePublicAppOrigin().replace(/\/$/, "");
  const storefrontUrl = `${origin}/t/${encodeURIComponent(input.slug)}`;
  const adminUrl = `${origin}${tenantAdminPublicPath(input.slug)}`;
  const body = checkoutActivationSms({
    businessName: input.businessName,
    storefrontUrl,
    adminUrl,
  });

  const sql = await getSql();
  const claimed = await sql<{ id: string }>`
    update shops set welcome_sms_sent_at = now()
    where id = ${input.shopId} and welcome_sms_sent_at is null
    returning id
  `.catch(() => []);
  if (!claimed[0]) return { sent: false, reason: "already" };

  let suppressed = false;
  try {
    const { isSuppressed } = await import("./lifecycle.server");
    suppressed = await isSuppressed("", e164);
  } catch {
    suppressed = false;
  }
  if (suppressed) return { sent: false, reason: "suppressed" };

  const { sendSms } = await import("./twilio-booking.server");
  const { appendMessagingNotice } = await import("./legal-notices");
  const sent = await sendSms(e164, appendMessagingNotice(body, "sms"));
  await sql`
    update shops set owner_phone = coalesce(nullif(btrim(owner_phone), ''), ${e164}),
      notify_phone = coalesce(nullif(btrim(notify_phone), ''), ${e164}),
      notification_phone = coalesce(nullif(btrim(notification_phone), ''), ${e164})
    where id = ${input.shopId}
  `.catch(() => undefined);
  return { sent: sent.ok, reason: sent.ok ? "send" : sent.detail.slice(0, 80) };
}

export async function readStripeCheckoutSession(sessionId: string): Promise<StripeSession> {
  if (!sessionId.startsWith("cs_")) throw new Error("Invalid checkout session");
  return stripeFetch(`checkout/sessions/${encodeURIComponent(sessionId)}`) as Promise<StripeSession>;
}

/**
 * Idempotent $1 storefront_unlock settlement shared by Stripe webhook + /api/checkout/activate.
 */
export async function activateStorefrontUnlockCheckoutSession(
  session: StripeSession,
  opts: { sendSms?: boolean } = {},
): Promise<CheckoutActivateResult> {
  const sessionId = String(session.id || "");
  if (!isPaidStorefrontUnlockSession(session)) {
    throw new Error("Checkout session is not a paid $1 unlock");
  }
  const meta = session.metadata ?? {};
  const slug = cleanShopSlug(meta.shop_slug || meta.lead_slug || meta.slug || "");
  if (!slug) throw new Error("Checkout session is missing shop slug");

  const { settleStorefrontUnlock } = await import("./storefront-unlock.server");
  const settled = await settleStorefrontUnlock({
    sessionId,
    paymentIntentId: paymentIntentIdFrom(session.payment_intent),
    leadId: meta.lead_id || meta.lead_slug || slug,
    slug,
    niche: meta.niche || meta.selected_trade || meta.selectedTrade || "contractor",
    businessName: meta.business_name || meta.businessName || meta.shop_name || slug,
    userId: meta.user_id || "",
    phone: meta.phone,
    email: meta.email || (typeof session.customer_email === "string" ? session.customer_email : ""),
    city: meta.city,
  });

  if (!settled.shopId) {
    return { sessionId, shopSlug: slug, shopId: "", already: false, sms: { sent: false, reason: "no_shop" } };
  }

  const claimedEvent = await claimCheckoutActivateEvent(settled.shopId, sessionId);

  try {
    const { provisionTenantAutonomously } = await import("./provision-tenant-autonomous.server");
    const { parseCheckoutProvisionMeta } = await import("./provision-tenant-autonomous");
    await provisionTenantAutonomously({
      stripeSessionId: sessionId,
      shopId: settled.shopId,
      slug: settled.shopSlug,
      meta: parseCheckoutProvisionMeta(meta, settled.shopSlug),
      origin: resolvePublicAppOrigin(),
    });
  } catch (err) {
    console.error(
      "[checkout-activate] provision threw",
      err instanceof Error ? err.message.slice(0, 200) : err,
    );
  }

  if (claimedEvent && !settled.already) {
    try {
      const lifecycle = await import("./lifecycle.server");
      await lifecycle.markAwaitingFirstRealLead({ shopId: settled.shopId });
      await lifecycle.sendSimulatedReadyAlert(
        settled.shopId,
        meta.business_name || meta.businessName || meta.shop_name || settled.shopSlug,
      );
    } catch (err) {
      console.error(
        "[checkout-activate] lifecycle threw",
        err instanceof Error ? err.message.slice(0, 200) : err,
      );
    }
  }

  const origin = resolvePublicAppOrigin().replace(/\/$/, "");
  const storefrontUrl = `${origin}/t/${encodeURIComponent(settled.shopSlug)}`;
  const adminUrl = `${origin}${tenantAdminPublicPath(settled.shopSlug)}`;
  const businessName = meta.business_name || meta.businessName || meta.shop_name || settled.shopSlug;
  const smsConsent = meta.sms_consent !== "0";

  let sms = { sent: false, reason: "skipped" };
  if (opts.sendSms !== false && claimedEvent) {
    sms = await sendActivationSms({
      shopId: settled.shopId,
      slug: settled.shopSlug,
      ownerPhone: meta.phone,
      businessName,
      smsConsent,
    });
  }

  if (claimedEvent) {
    await writeDashboardWelcomeNotice({
      shopId: settled.shopId,
      sessionId,
      businessName,
      storefrontUrl,
      adminUrl,
      smsDetail: sms.sent ? "activation_sms_sent" : sms.reason,
    });
  }

  if (claimedEvent && !settled.already) {
    void import("./outreach-live-optimizer.server")
      .then((mod) =>
        mod.recordInteractionForLead({
          leadId: meta.lead_slug || meta.lead_id || settled.shopSlug,
          eventType: "unlocked_1_dollar",
          channel: "stripe",
          businessName,
          niche: meta.niche || "",
          variantKey: String(meta.variant_id || meta.pitch_angle_id || ""),
          payloadSnippet: `$1 unlock · ${settled.shopSlug}`,
        }),
      )
      .catch(() => undefined);
  }

  void import("./growth-engine.server")
    .then((mod) =>
      mod.recordFunnelEvent({
        leadId: meta.lead_id || meta.lead_slug || settled.shopSlug,
        event: "dollar_unlocked",
        trade: meta.niche || "plumbing",
        city: meta.city || "",
        variantId: String(meta.variant_id || ""),
        revenueCents: 100,
      }),
    )
    .catch(() => undefined);

  return {
    sessionId,
    shopSlug: settled.shopSlug,
    shopId: settled.shopId,
    already: settled.already && !claimedEvent,
    sms,
  };
}

export async function loadTenantAdminGate(slug: string): Promise<{
  slug: string;
  hasPassword: boolean;
  sessionOk: boolean;
}> {
  const key = cleanShopSlug(slug);
  const sql = await getSql();
  const rows = await sql<{ admin_password_hash: string | null }>`
    select admin_password_hash from shops where slug = ${key} limit 1
  `.catch(() => []);
  const sessionOk = await tenantAdminSessionValid(key);
  return {
    slug: key,
    hasPassword: Boolean(rows[0]?.admin_password_hash),
    sessionOk,
  };
}