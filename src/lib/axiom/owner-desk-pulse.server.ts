import "server-only";

import { getSql } from "@/lib/db";
import { newId } from "@/lib/utils";
import { cleanShopSlug } from "./hydrate-storefront";
import { readChaChingMetricsForShop } from "./cha-ching.server";
import { emptyChaChingMetrics } from "./cha-ching-metrics";
import {
  buildConnectionPills,
  parsePulseKind,
  rollupOwnerDeskPulse,
  type LeadPulseRow,
  type OwnerDeskPulse,
  type PulseEventRow,
  type PulseKind,
} from "./owner-desk-pulse.ts";
import { parseBookingAttributionJson } from "./booking-attribution.ts";
import type { Appointment, Service } from "./types";

type Sql = Awaited<ReturnType<typeof getSql>>;

function clip(value: unknown, max: number): string {
  return String(value ?? "")
    .trim()
    .slice(0, max);
}

function missingRelation(err: unknown): boolean {
  const message = err instanceof Error ? err.message : "";
  return /does not exist|undefined_table|undefined_column/i.test(message);
}

export async function recordStorefrontPulse(input: {
  slug: string;
  kind: PulseKind;
  tileId?: string;
  utmCampaign?: string;
  postId?: string;
  service?: string;
  isSimulated?: boolean;
}): Promise<boolean> {
  const slug = cleanShopSlug(input.slug);
  if (!slug) return false;
  const sql = await getSql();
  const shops = await sql<{ id: string }>`
    select id from shops where slug = ${slug} limit 1
  `.catch(() => []);
  const shopId = shops[0]?.id;
  if (!shopId) return false;
  try {
    await sql`
      insert into shop_storefront_pulse (
        id, shop_id, slug, kind, tile_id, utm_campaign, post_id, service, is_simulated
      ) values (
        ${newId("pls")},
        ${shopId},
        ${slug},
        ${input.kind},
        ${clip(input.tileId, 80)},
        ${clip(input.utmCampaign, 80)},
        ${clip(input.postId, 80)},
        ${clip(input.service, 80)},
        ${input.isSimulated === true}
      )
    `;
    return true;
  } catch (err) {
    if (missingRelation(err)) return false;
    throw err;
  }
}

async function loadPulseEvents(sql: Sql, shopId: string): Promise<PulseEventRow[]> {
  try {
    const rows = await sql<{
      kind: string;
      tile_id: string;
      utm_campaign: string;
      post_id: string;
      service: string;
      is_simulated: boolean;
      created_at: string;
    }>`
      select kind, tile_id, utm_campaign, post_id, service, coalesce(is_simulated, false) as is_simulated,
             created_at::text
      from shop_storefront_pulse
      where shop_id = ${shopId}
        and created_at >= now() - interval '7 days'
      order by created_at desc
      limit 2000
    `;
    return rows.map((row) => ({
      kind: row.kind,
      tileId: row.tile_id,
      utmCampaign: row.utm_campaign,
      postId: row.post_id,
      service: row.service,
      isSimulated: row.is_simulated,
      createdAt: row.created_at,
    }));
  } catch (err) {
    if (missingRelation(err)) return [];
    throw err;
  }
}

async function loadLeadPulses(sql: Sql, shopId: string): Promise<LeadPulseRow[]> {
  try {
    const rows = await sql<{
      contact_meta: unknown;
      is_simulated: boolean | null;
      created_at: string;
    }>`
      select contact_meta, coalesce(is_simulated, false) as is_simulated, created_at::text
      from consumer_leads
      where shop_id = ${shopId}
        and created_at >= now() - interval '7 days'
      order by created_at desc
      limit 400
    `;
    return rows.map((row) => {
      const meta = row.contact_meta && typeof row.contact_meta === "object" ? (row.contact_meta as Record<string, unknown>) : {};
      const answers =
        meta.answers && typeof meta.answers === "object" ? (meta.answers as Record<string, unknown>) : {};
      return {
        answers,
        isSimulated: Boolean(row.is_simulated),
        createdAt: row.created_at,
        jobLeadStatus: String(answers.job_lead_status ?? ""),
      };
    });
  } catch (err) {
    if (missingRelation(err)) return [];
    throw err;
  }
}

async function loadAccountStatuses(sql: Sql, shopId: string): Promise<Array<{ platform: string; status: string }>> {
  try {
    const rows = await sql<{ platform: string; status: string }>`
      select platform, status from shop_social_accounts where shop_id = ${shopId}
    `;
    return rows.map((row) => ({ platform: row.platform, status: row.status }));
  } catch (err) {
    if (missingRelation(err)) return [];
    throw err;
  }
}

async function loadAppointments(sql: Sql, shopId: string): Promise<Appointment[]> {
  try {
    const rows = await sql<{
      id: string;
      service_id: string | null;
      status: string;
      starts_at: string;
      payment_cents: number | null;
      payment_status: string | null;
      is_simulated: boolean | null;
      attribution_json: unknown;
    }>`
      select id, service_id, status, starts_at::text, payment_cents, payment_status,
             coalesce(is_simulated, false) as is_simulated, attribution_json
      from appointments
      where shop_id = ${shopId}
      order by starts_at desc
      limit 200
    `.catch(async () => {
      const fallback = await sql<{
        id: string;
        service_id: string | null;
        status: string;
        starts_at: string;
        payment_cents: number | null;
        payment_status: string | null;
        is_simulated: boolean | null;
      }>`
        select id, service_id, status, starts_at::text, payment_cents, payment_status,
               coalesce(is_simulated, false) as is_simulated
        from appointments
        where shop_id = ${shopId}
        order by starts_at desc
        limit 200
      `;
      return fallback.map((row) => ({ ...row, attribution_json: {} }));
    });
    return rows.map((row) => {
      const appointment: Appointment & { isSimulated?: boolean } = {
        id: row.id,
        shopId,
        employeeId: "",
        employeeName: "",
        serviceId: row.service_id ?? "",
        serviceName: "",
        customerName: "",
        customerPhone: "",
        startsAt: row.starts_at,
        status: (row.status as Appointment["status"]) || "pending",
        paymentCents: Number(row.payment_cents ?? 0) || 0,
        paymentStatus: row.payment_status || "unpaid",
        paymentRef: null,
        isSimulated: Boolean(row.is_simulated),
        attributionJson: parseBookingAttributionJson(row.attribution_json),
      };
      return appointment;
    });
  } catch {
    return [];
  }
}

async function loadServices(sql: Sql, shopId: string): Promise<Service[]> {
  try {
    const rows = await sql<{ id: string; name: string; price_cents: number | null }>`
      select id, name, price_cents from services where shop_id = ${shopId}
    `;
    return rows.map((row) => ({
      id: row.id,
      shopId,
      name: row.name,
      description: "",
      durationMin: 60,
      priceCents: Number(row.price_cents ?? 0) || 0,
      group: "",
      priceUnit: "flat" as const,
    }));
  } catch {
    return [];
  }
}

export async function loadOwnerDeskPulse(slug: string): Promise<OwnerDeskPulse | null> {
  const key = cleanShopSlug(slug);
  if (!key) return null;
  const sql = await getSql();
  const shops = await sql<{ id: string }>`
    select id from shops where slug = ${key} limit 1
  `.catch(() => []);
  const shopId = shops[0]?.id;
  if (!shopId) return null;
  const { fetchTenantSocialGate } = await import("./tenant-social-billing.server");
  const { tenantSocialFunded } = await import("@/lib/zernio-guards");
  const gate = await fetchTenantSocialGate(key);
  const billingStatus = (
    await sql<{ status: string | null }>`
      select status from shop_billing where shop_id = ${shopId} limit 1
    `.catch(() => [])
  )[0]?.status;
  const billingPaused = /trial|past_due|canceled|unpaid/i.test(String(billingStatus ?? ""));
  const socialPaused = gate ? !tenantSocialFunded(gate) : billingPaused;
  const [events, leads, accounts, appointments, services, billingRows] = await Promise.all([
    loadPulseEvents(sql, shopId),
    loadLeadPulses(sql, shopId),
    loadAccountStatuses(sql, shopId),
    loadAppointments(sql, shopId),
    loadServices(sql, shopId),
    sql<{ plan: string | null; status: string | null; price_cents: number | null }>`
      select plan, status, price_cents from shop_billing where shop_id = ${shopId} limit 1
    `.catch(() => []),
  ]);
  const billing = billingRows[0]
    ? {
        plan: billingRows[0].plan ?? "trial",
        status: billingRows[0].status ?? "",
        priceCents: Number(billingRows[0].price_cents ?? 0) || 0,
        gearGuardianBps: 150,
      }
    : null;
  const pulse = rollupOwnerDeskPulse({
    events,
    leads,
    appointments,
    services,
    billing,
    accounts,
    socialPaused,
  });
  const remote = await readChaChingMetricsForShop(key).catch(() => emptyChaChingMetrics(billing ?? undefined));
  return {
    ...pulse,
    roi: remote.jobsBookedToday || remote.pipelineRevenueCents ? remote : pulse.roi,
    connections: pulse.connections.length ? pulse.connections : buildConnectionPills({ accounts, socialPaused }),
  };
}

export { parsePulseKind };
