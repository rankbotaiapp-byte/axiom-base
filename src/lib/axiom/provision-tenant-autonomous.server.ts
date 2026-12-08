import "server-only";

import { getSql } from "@/lib/db";
import { resolveCatalogNiche } from "@/config/catalog";
import {
  autonomousProvisionEventId,
  launchPathAfterProvision,
  type CheckoutProvisionMeta,
} from "./provision-tenant-autonomous.ts";
import {
  DEFAULT_SERVICE_HOURS_END,
  DEFAULT_SERVICE_HOURS_START,
} from "./sprint2-dispatch.ts";
import { resolvePublicAppOrigin } from "./public-app-url.ts";
import {
  bindTwilioNumberWebhooks,
  preferredAreaCodeFromPhone,
  purchaseLocalTwilioNumber,
} from "./twilio-tenant-number.server.ts";

export type ProvisionTenantAutonomousInput = {
  stripeSessionId: string;
  shopId: string;
  slug: string;
  meta: CheckoutProvisionMeta;
  origin?: string;
};

export type ProvisionTenantAutonomousResult = {
  already: boolean;
  shopId: string;
  slug: string;
  axiomPhone: string;
  autopilotPostsStaged: number;
  storefrontLive: boolean;
  launchWizardPath: string;
};

async function claimProvisionEvent(shopId: string, sessionId: string): Promise<boolean> {
  const sql = await getSql();
  const id = autonomousProvisionEventId(sessionId);
  const rows = await sql<{ id: string }>`
    insert into shop_events (id, shop_id, type, payload)
    values (${id}, ${shopId}, ${"autonomous_provision"}, ${JSON.stringify({ sessionId, startedAt: new Date().toISOString() })})
    on conflict (id) do nothing
    returning id
  `.catch(() => [] as { id: string }[]);
  return Boolean(rows[0]?.id);
}

async function markProvisionComplete(
  shopId: string,
  sessionId: string,
  payload: Record<string, unknown>,
): Promise<void> {
  const sql = await getSql();
  const id = autonomousProvisionEventId(sessionId);
  await sql`
    update shop_events
    set payload = ${JSON.stringify({ ...payload, sessionId, completedAt: new Date().toISOString() })}
    where id = ${id} and shop_id = ${shopId}
  `.catch(() => undefined);
}

async function activateStorefrontAndDesk(input: {
  shopId: string;
  slug: string;
  niche: string;
  city: string;
  state: string;
}): Promise<void> {
  const sql = await getSql();
  const niche = resolveCatalogNiche(input.niche);
  await sql`
    update shops
    set niche = ${niche},
        autopilot_active = true,
        ai_content_autopilot = true,
        service_hours_start = coalesce(nullif(service_hours_start, ''), ${DEFAULT_SERVICE_HOURS_START}),
        service_hours_end = coalesce(nullif(service_hours_end, ''), ${DEFAULT_SERVICE_HOURS_END}),
        onboarding_completed_at = null
    where id = ${input.shopId}
  `.catch(() => undefined);

  await sql`
    update tenants t
    set publish_status = 'published',
        unlock_status = 'unlocked',
        unlocked_at = coalesce(t.unlocked_at, now()),
        plan_status = case when t.plan_status = 'none' then 'trialing' else t.plan_status end
    from shops s
    where t.shop_id = s.id and s.id = ${input.shopId}
  `.catch(() => undefined);

  const { notePlanAndPublish } = await import("./storefront-unlock.server.ts");
  await notePlanAndPublish({ slug: input.slug, planStatus: "trialing" }).catch(() => undefined);
}

async function allocateTwilioLine(input: {
  shopId: string;
  slug: string;
  businessName: string;
  ownerPhone?: string;
  origin?: string;
}): Promise<string> {
  const { provisionAxiomNumberAfterUnlock } = await import("./axiom-business-number.server.ts");
  const area = preferredAreaCodeFromPhone(input.ownerPhone);
  const sql = await getSql();
  const existing = await sql<{ axiom_phone_number: string | null }>`
    select axiom_phone_number from shops where id = ${input.shopId} limit 1
  `.catch(() => [] as { axiom_phone_number: string | null }[]);
  if (existing[0]?.axiom_phone_number) {
    const e164 = existing[0].axiom_phone_number;
    await bindTwilioNumberWebhooks({ e164, slug: input.slug, origin: input.origin }).catch(() => undefined);
    return e164;
  }

  const taken = await sql<{ axiom_phone_number: string }>`
    select axiom_phone_number from shops where axiom_phone_number <> ''
  `.catch(() => [] as { axiom_phone_number: string }[]);
  const avoid = new Set(taken.map((row) => row.axiom_phone_number));
  const purchased = await purchaseLocalTwilioNumber({ areaCode: area, avoid });
  if (purchased) {
    await sql`
      insert into axiom_phone_pool (e164, status, shop_id, assigned_at)
      values (${purchased}, 'assigned', ${input.shopId}, now())
      on conflict (e164) do update set shop_id = ${input.shopId}, status = 'assigned', assigned_at = coalesce(axiom_phone_pool.assigned_at, now())
    `.catch(() => undefined);
  }

  const view = await provisionAxiomNumberAfterUnlock({
    shopId: input.shopId,
    slug: input.slug,
    businessName: input.businessName,
    ownerPhone: input.ownerPhone,
  });
  if (view.e164) {
    await bindTwilioNumberWebhooks({ e164: view.e164, slug: input.slug, origin: input.origin }).catch(() => undefined);
  }
  return view.e164 || "";
}

export async function seedAutopilotWeekForShop(shopId: string, origin?: string): Promise<number> {
  const { seedAutopilotWeekForShopInternal } = await import("./demand-radar.server.ts");
  return seedAutopilotWeekForShopInternal(shopId, origin);
}

/**
 * Idempotent post-checkout provisioning: storefront live, Twilio line, 7-day Autopilot seed.
 * `/master` does not need to touch new tenants manually.
 */
export async function provisionTenantAutonomously(
  input: ProvisionTenantAutonomousInput,
): Promise<ProvisionTenantAutonomousResult> {
  const sessionId = input.stripeSessionId.trim();
  const slug = input.slug.trim().toLowerCase();
  const launchWizardPath = launchPathAfterProvision(slug, sessionId);
  const origin = resolvePublicAppOrigin(input.origin);

  if (!sessionId || !input.shopId || !slug) {
    return {
      already: true,
      shopId: input.shopId,
      slug,
      axiomPhone: "",
      autopilotPostsStaged: 0,
      storefrontLive: false,
      launchWizardPath,
    };
  }

  const claimed = await claimProvisionEvent(input.shopId, sessionId);
  if (!claimed) {
    return {
      already: true,
      shopId: input.shopId,
      slug,
      axiomPhone: "",
      autopilotPostsStaged: 0,
      storefrontLive: true,
      launchWizardPath,
    };
  }

  await activateStorefrontAndDesk({
    shopId: input.shopId,
    slug,
    niche: input.meta.niche,
    city: input.meta.city,
    state: input.meta.state,
  });

  const axiomPhone = await allocateTwilioLine({
    shopId: input.shopId,
    slug,
    businessName: input.meta.businessName || slug,
    ownerPhone: input.meta.phone,
    origin,
  });

  const autopilotPostsStaged = await seedAutopilotWeekForShop(input.shopId, origin);

  await markProvisionComplete(input.shopId, sessionId, {
    axiomPhone,
    autopilotPostsStaged,
    slug,
  });

  return {
    already: false,
    shopId: input.shopId,
    slug,
    axiomPhone,
    autopilotPostsStaged,
    storefrontLive: true,
    launchWizardPath,
  };
}