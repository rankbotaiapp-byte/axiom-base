import "server-only";

import { getSql } from "@/lib/db";
import { checkDispatchMobile } from "./plumber-outreach";
import { isNotifyEmail } from "./notify-target";
import { isCheckoutSessionId, type OnboardSuccessRead, shopDay1Href } from "./onboard-success";
import { settleTerritorySession } from "./provision";
import { lockDispatchPhone } from "./dispatch.server";

export async function readOnboardSuccessPage(sessionId: string): Promise<OnboardSuccessRead> {
  if (!isCheckoutSessionId(sessionId)) throw Object.assign(new Error("Invalid session"), { status: 400 });
  const settled = await settleTerritorySession(sessionId);
  const shop = settled.shop as {
    slug?: string;
    name?: string;
    city?: string;
    phone?: string;
    email?: string;
    claimToken?: string;
  };
  return {
    sessionId,
    leadSlug: settled.leadSlug,
    shopSlug: shop.slug || settled.leadSlug,
    claimToken: shop.claimToken || "",
    businessName: shop.name || settled.leadSlug,
    city: shop.city || "",
    phone: shop.phone || "",
    email: shop.email || "",
  };
}

export type GrantOnboardLaunchInput = {
  sessionId: string;
  phone: string;
  email: string;
  sms: boolean;
  emailChannel: boolean;
  push: boolean;
};

export type GrantOnboardLaunchResult = {
  shopSlug: string;
  claimToken?: string;
  deskPath?: string;
};

export async function grantOnboardLaunchDesk(input: GrantOnboardLaunchInput): Promise<GrantOnboardLaunchResult> {
  const sessionId = input.sessionId.trim();
  if (!isCheckoutSessionId(sessionId)) throw Object.assign(new Error("Invalid session"), { status: 400 });

  const cell = checkDispatchMobile(input.phone);
  if (!cell.ok) throw Object.assign(new Error(cell.reason), { status: 400 });
  if (!isNotifyEmail(input.email)) {
    throw Object.assign(new Error("Enter the inbox that should get booking alerts."), { status: 400 });
  }

  const page = await readOnboardSuccessPage(sessionId);
  const slug = page.shopSlug;
  const e164 = cell.e164;

  if (input.sms) {
    await lockDispatchPhone(slug, e164);
  } else {
    try {
      const sql = await getSql();
      await sql`
        update shops
        set notify_sms_enabled = false
        where slug = ${slug}
      `;
    } catch {
      /* optional columns */
    }
  }

  const email = input.email.trim().slice(0, 120);
  try {
    const sql = await getSql();
    await sql`
      update shops
      set notify_email = ${email},
          notification_email = ${email},
          notify_email_enabled = ${input.emailChannel}
      where slug = ${slug}
    `;
  } catch {
    /* Neon optional */
  }

  const { getTenantBySlug, updateTenant } = await import("@/lib/axiom-landing/tenants/store");
  const tenant = await getTenantBySlug(slug, { fresh: true }).catch(() => null);
  if (tenant) {
    await updateTenant(tenant.id, {
      email: email,
      notification_email: email,
      notify_email_enabled: input.emailChannel,
      ...(input.sms ? { dispatch_phone: e164, notification_phone: e164, notify_sms_enabled: true } : { notify_sms_enabled: false }),
    }).catch(() => undefined);
  }

  void input.push;

  const deskPath = shopDay1Href(slug, {
    claimToken: page.claimToken || undefined,
    phone: e164,
    sessionId,
  });

  return {
    shopSlug: slug,
    claimToken: page.claimToken || undefined,
    deskPath,
  };
}