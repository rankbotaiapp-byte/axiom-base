import { getSql } from "@/lib/db";
import { rollupAttributedAppointments } from "./booking-attribution-rollup.ts";
import { parseBookingAttributionJson } from "./booking-attribution.ts";
import type { ChaChingMetrics } from "./cha-ching-metrics";
import { emptyChaChingMetrics } from "./cha-ching-metrics";
import { axiomSubscriptionCostCents, netRoiCents, type BillingForRoi } from "./closed-job.ts";
import type { Appointment, Service } from "./types";

function pacificDay(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date());
}

type Sql = Awaited<ReturnType<typeof getSql>>;

async function loadBilling(sql: Sql, shopId: string): Promise<BillingForRoi> {
  try {
    const rows = await sql<{
      plan: string | null;
      status: string | null;
      price_cents: number | null;
      awaiting_first_real_lead: boolean | null;
    }>`
      select plan, status, price_cents, awaiting_first_real_lead
      from shop_billing where shop_id = ${shopId} limit 1
    `;
    const row = rows[0];
    return {
      plan: row?.plan,
      status: row?.status,
      priceCents: row?.price_cents ?? 0,
      awaitingFirstRealLead: Boolean(row?.awaiting_first_real_lead),
    };
  } catch {
    try {
      const rows = await sql<{ plan: string | null; status: string | null; price_cents: number | null }>`
        select plan, status, price_cents from shop_billing where shop_id = ${shopId} limit 1
      `;
      return {
        plan: rows[0]?.plan,
        status: rows[0]?.status,
        priceCents: rows[0]?.price_cents ?? 0,
        awaitingFirstRealLead: false,
      };
    } catch {
      return {};
    }
  }
}

export async function readChaChingMetricsForShop(slug: string): Promise<ChaChingMetrics> {
  const key = slug.trim().toLowerCase();
  if (!key) return emptyChaChingMetrics();

  let sql: Sql;
  try {
    sql = await getSql();
  } catch {
    return emptyChaChingMetrics();
  }

  const shops = await sql<{ id: string }>`
    select id from shops where slug = ${key} limit 1
  `;
  const shopId = shops[0]?.id;
  if (!shopId) return emptyChaChingMetrics();

  const billing = await loadBilling(sql, shopId);
  const today = pacificDay();
  let jobsBookedToday = 0;
  let pipelineRevenueCents = 0;
  let paidRevenueCents = 0;
  let lastEventAt: string | null = null;

  try {
    const booked = await sql<{ n: number; cents: number; latest: string | null }>`
      select
        count(*)::int as n,
        coalesce(sum(case when payment_cents > 0 then payment_cents else 0 end), 0)::int as cents,
        max(created_at)::text as latest
      from appointments
      where shop_id = ${shopId}
        and status in ('pending', 'confirmed', 'completed')
        and coalesce(is_simulated, false) = false
        and (created_at at time zone 'America/Los_Angeles')::date = ${today}::date
    `;
    jobsBookedToday = Number(booked[0]?.n ?? 0) || 0;
    pipelineRevenueCents = Number(booked[0]?.cents ?? 0) || 0;
    lastEventAt = booked[0]?.latest ?? null;
  } catch {
    try {
      const booked = await sql<{ n: number; cents: number; latest: string | null }>`
        select
          count(*)::int as n,
          coalesce(sum(case when payment_cents > 0 then payment_cents else 0 end), 0)::int as cents,
          max(created_at)::text as latest
        from appointments
        where shop_id = ${shopId}
          and status in ('pending', 'confirmed', 'completed')
          and (created_at at time zone 'America/Los_Angeles')::date = ${today}::date
      `;
      jobsBookedToday = Number(booked[0]?.n ?? 0) || 0;
      pipelineRevenueCents = Number(booked[0]?.cents ?? 0) || 0;
      lastEventAt = booked[0]?.latest ?? null;
    } catch {
      /* appointments optional */
    }
  }

  try {
    const paid = await sql<{ cents: number }>`
      select coalesce(sum(payment_cents), 0)::int as cents
      from appointments
      where shop_id = ${shopId}
        and payment_status = 'paid'
        and coalesce(is_simulated, false) = false
        and date_trunc('month', created_at at time zone 'America/Los_Angeles')
          = date_trunc('month', (${today}::date)::timestamp)
    `;
    paidRevenueCents = Number(paid[0]?.cents ?? 0) || 0;
  } catch {
    try {
      const paid = await sql<{ cents: number }>`
        select coalesce(sum(payment_cents), 0)::int as cents
        from appointments
        where shop_id = ${shopId}
          and payment_status = 'paid'
          and date_trunc('month', created_at at time zone 'America/Los_Angeles')
            = date_trunc('month', (${today}::date)::timestamp)
      `;
      paidRevenueCents = Number(paid[0]?.cents ?? 0) || 0;
    } catch {
      paidRevenueCents = pipelineRevenueCents;
    }
  }

  let avgResponseSeconds = 0;
  try {
    const turns = await sql<{ created_at: string; prev: string | null }>`
      select created_at::text as created_at, lag(created_at) over (order by created_at)::text as prev
      from sms_inbound_turns
      where shop_id = ${shopId}
        and (created_at at time zone 'America/Los_Angeles')::date = ${today}::date
      order by created_at desc
      limit 24
    `;
    const samples: number[] = [];
    for (const row of turns) {
      if (row.prev && row.created_at) {
        const delta = (new Date(row.created_at).getTime() - new Date(row.prev).getTime()) / 1000;
        if (delta > 0 && delta < 600) samples.push(Math.round(delta));
      }
    }
    if (samples.length > 0) {
      avgResponseSeconds = Math.round(samples.reduce((a, b) => a + b, 0) / samples.length);
    }
  } catch {
    /* optional */
  }

  let attributedByPost: ChaChingMetrics["attributedByPost"] = [];
  let attributedByService: ChaChingMetrics["attributedByService"] = [];
  try {
    const aptRows = await sql<{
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
        and status <> 'cancelled'
        and coalesce(is_simulated, false) = false
        and created_at >= now() - interval '7 days'
      order by created_at desc
      limit 240
    `;
    const svcRows = await sql<{ id: string; name: string; price_cents: number | null }>`
      select id, name, price_cents from services where shop_id = ${shopId}
    `.catch(() => []);
    const services: Service[] = svcRows.map((row) => ({
      id: row.id,
      shopId,
      name: row.name,
      description: "",
      durationMin: 60,
      priceCents: Number(row.price_cents ?? 0) || 0,
      group: "",
      priceUnit: "flat" as const,
    }));
    const appointments: Appointment[] = aptRows.map((row) => ({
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
      attributionJson: parseBookingAttributionJson(row.attribution_json),
      isSimulated: Boolean(row.is_simulated),
    }));
    const rollup = rollupAttributedAppointments(appointments, services);
    attributedByPost = rollup.byPost;
    attributedByService = rollup.byService;
  } catch {
    attributedByPost = [];
    attributedByService = [];
  }

  const verified = Math.max(paidRevenueCents, pipelineRevenueCents);
  const emptyBook = jobsBookedToday <= 0 && verified <= 0;
  return {
    source: "live",
    jobsBookedToday,
    pipelineRevenueCents,
    paidRevenueCents,
    subscriptionCostCents: axiomSubscriptionCostCents(billing),
    netRoiCents: netRoiCents(verified, billing),
    emptyBook,
    emptyMessage: emptyBook ? emptyChaChingMetrics(billing).emptyMessage : "",
    avgResponseSeconds,
    lastEventAt,
    attributedByPost,
    attributedByService,
  };
}

export async function resolveChaChingMetrics(slug: string): Promise<ChaChingMetrics> {
  return readChaChingMetricsForShop(slug);
}
