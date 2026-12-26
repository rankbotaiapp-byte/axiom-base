import "server-only";
import { getSql } from "@/lib/db";
import { newId } from "@/lib/utils";
import { env } from "@/lib/env.server";
import { parseOutreachMode } from "./outreach-queue";
import {
  contractorNewJobSms,
  homeownerAcceptedSms,
  homeownerUnclaimedHoldSms,
  isOwnerJobAcceptReply,
  JOB_LEAD_ESCALATION_MS,
  mergeJobLeadAnswers,
  parseJobLeadMeta,
  type JobLeadTimeWindow,
} from "./storefront-job-lead";
import { destinationSuppressed } from "./outreach-suppression.server";
import { resolvePublicAppOrigin } from "./public-app-url";
import { last10Digits } from "./outreach-live-optimizer.ts";
import { JOB_LEAD_DEPOSIT_HOLD_CENTS } from "@/lib/stripe/deposit-hold";
import { persistDepositAppointmentWithAttribution } from "./storefront-booking-persist.ts";

type Sql = Awaited<ReturnType<typeof getSql>>;

export type JobLeadDepositHoldResult =
  | {
      ok: true;
      available: true;
      checkoutUrl: string;
      sessionId: string;
      depositCents: number;
      appointmentId: string;
    }
  | { ok: true; available: false; reason: "connect_not_ready" | "stripe_not_configured" | "stripe_hold_unavailable" }
  | {
      ok: false;
      error: string;
      code: "not_found" | "lead_not_found" | "appointment_persist_failed";
    };

async function insertDepositHoldAppointmentRow(
  sql: Sql,
  input: {
    appointmentId: string;
    shopId: string;
    desk: { employeeId: string; serviceId: string } | null;
    customerName: string;
    customerPhone: string;
    startsAt: string;
    depositCents: number;
    sessionId: string;
    attributionJson: string;
  },
  includeIsSimulated: boolean,
): Promise<void> {
  if (input.desk) {
    if (includeIsSimulated) {
      await sql`
        insert into appointments (
          id, shop_id, employee_id, service_id, customer_name, customer_phone,
          starts_at, status, payment_status, payment_cents, payment_ref, is_simulated, attribution_json
        ) values (
          ${input.appointmentId}, ${input.shopId}, ${input.desk.employeeId}, ${input.desk.serviceId},
          ${input.customerName}, ${input.customerPhone},
          ${input.startsAt}, 'pending', 'unpaid', ${input.depositCents}, ${input.sessionId}, false,
          ${input.attributionJson}::jsonb
        )
      `;
      return;
    }
    await sql`
      insert into appointments (
        id, shop_id, employee_id, service_id, customer_name, customer_phone,
        starts_at, status, payment_status, payment_cents, payment_ref, attribution_json
      ) values (
        ${input.appointmentId}, ${input.shopId}, ${input.desk.employeeId}, ${input.desk.serviceId},
        ${input.customerName}, ${input.customerPhone},
        ${input.startsAt}, 'pending', 'unpaid', ${input.depositCents}, ${input.sessionId},
        ${input.attributionJson}::jsonb
      )
    `;
    return;
  }
  if (includeIsSimulated) {
    await sql`
      insert into appointments (
        id, shop_id, customer_name, customer_phone, starts_at, status, payment_status, payment_cents,
        payment_ref, is_simulated, attribution_json
      ) values (
        ${input.appointmentId}, ${input.shopId}, ${input.customerName}, ${input.customerPhone},
        ${input.startsAt}, 'pending', 'unpaid', ${input.depositCents}, ${input.sessionId}, false,
        ${input.attributionJson}::jsonb
      )
    `;
    return;
  }
  await sql`
    insert into appointments (
      id, shop_id, customer_name, customer_phone, starts_at, status, payment_status, payment_cents,
      payment_ref, attribution_json
    ) values (
      ${input.appointmentId}, ${input.shopId}, ${input.customerName}, ${input.customerPhone},
      ${input.startsAt}, 'pending', 'unpaid', ${input.depositCents}, ${input.sessionId},
      ${input.attributionJson}::jsonb
    )
  `;
}

export async function createJobLeadDepositHold(input: {
  slug: string;
  leadId: string;
  origin: string;
}): Promise<JobLeadDepositHoldResult> {
  const { stripeConfigured, requestOrigin, createConnectDepositHoldCheckout } = await import("./payments.server");
  const { resolveShopIdBySlug } = await import("./lifecycle.server");
  if (!stripeConfigured()) {
    return { ok: true, available: false, reason: "stripe_not_configured" };
  }

  const sql = await getSql();
  const shop = await resolveShopIdBySlug(input.slug);
  if (!shop) return { ok: false, error: "Shop not found.", code: "not_found" };

  const billing = await sql<{ stripe_account_id: string | null; stripe_charges_enabled: boolean | null }>`
    select stripe_account_id, stripe_charges_enabled from shop_billing where shop_id = ${shop.id} limit 1
  `;
  const destination = billing[0]?.stripe_account_id?.trim() || "";
  if (!destination || !billing[0]?.stripe_charges_enabled) {
    return { ok: true, available: false, reason: "connect_not_ready" };
  }

  const lead = await sql<{ contact_phone: string; contact_name: string; contact_meta: unknown }>`
    select contact_phone, contact_name, contact_meta from consumer_leads where id = ${input.leadId}::uuid limit 1
  `;
  if (!lead[0]) return { ok: false, error: "Lead not found.", code: "lead_not_found" };

  const jobMeta = parseJobLeadMeta(lead[0].contact_meta);
  const metaRoot =
    lead[0].contact_meta && typeof lead[0].contact_meta === "object"
      ? (lead[0].contact_meta as Record<string, unknown>)
      : {};
  const leadAnswers =
    metaRoot.answers && typeof metaRoot.answers === "object"
      ? (metaRoot.answers as Record<string, string>)
      : {};
  const { bookingAttributionFromAnswers, finalizeBookingAttribution, bookingAttributionToSqlJson } =
    await import("./booking-attribution.ts");
  const leadAttr = bookingAttributionFromAnswers(leadAnswers);
  const { resolveShopBookingEmployee } = await import("./employee-desk.server");
  const desk = await resolveShopBookingEmployee(shop.id, jobMeta.preferred_employee_id, leadAttr.service_id);
  const finalized = finalizeBookingAttribution(leadAnswers, desk?.serviceId || leadAttr.service_id);
  const attributionJson = bookingAttributionToSqlJson({
    ...finalized,
    tenant_slug: finalized.tenant_slug || input.slug,
  });
  const appointmentId = newId("apt");
  const depositCents = JOB_LEAD_DEPOSIT_HOLD_CENTS;
  const origin = (input.origin || requestOrigin()).replace(/\/$/, "");
  const successUrl = `${origin}/t/${encodeURIComponent(input.slug)}?deposit=ok`;
  const cancelUrl = `${origin}/t/${encodeURIComponent(input.slug)}?deposit=cancel`;

  let session: { id: string; url: string };
  try {
    session = await createConnectDepositHoldCheckout({
      destination,
      amountCents: depositCents,
      serviceName: "Priority dispatch deposit hold",
      shopId: shop.id,
      appointmentId,
      leadId: input.leadId,
      shopSlug: input.slug,
      successUrl,
      cancelUrl,
      tenantSlug: finalized.tenant_slug || input.slug,
      situationTag: finalized.situation_tag,
      channel: finalized.channel,
      campaignId: finalized.campaign_id || finalized.utm_campaign,
    });
  } catch {
    return { ok: true, available: false, reason: "stripe_hold_unavailable" };
  }

  const startsAt = new Date(Date.now() + 24 * 3600_000).toISOString();
  const persistRow = await persistDepositAppointmentWithAttribution((includeIsSimulated) =>
    insertDepositHoldAppointmentRow(
      sql,
      {
        appointmentId,
        shopId: shop.id,
        desk: desk
          ? { employeeId: desk.employeeId, serviceId: desk.serviceId }
          : null,
        customerName: lead[0].contact_name,
        customerPhone: lead[0].contact_phone,
        startsAt,
        depositCents,
        sessionId: session.id,
        attributionJson,
      },
      includeIsSimulated,
    ),
  );
  if (!persistRow.ok) {
    console.error("[storefront/job-lead-deposit]", {
      slug: input.slug,
      leadId: input.leadId,
      appointmentId,
      code: persistRow.code,
      detail: persistRow.message,
    });
    return {
      ok: false,
      code: "appointment_persist_failed",
      error: "Could not reserve your booking slot. Please try again or call the shop.",
    };
  }

  if (desk) {
    const { notifyBookingParties } = await import("./notify.server");
    await notifyBookingParties({
      shopId: shop.id,
      shopName: shop.name,
      employeeId: desk.employeeId,
      guestName: lead[0].contact_name,
      guestPhone: lead[0].contact_phone,
      guestEmail: "",
      serviceName: desk.serviceName,
      employeeName: desk.employeeName,
      startsAt,
      phase: "request",
    }).catch(() => undefined);
  }

  return {
    ok: true,
    available: true,
    checkoutUrl: session.url,
    sessionId: session.id,
    depositCents,
    appointmentId,
  };
}

function phonesMatch(a: string, b: string): boolean {
  const da = last10Digits(a);
  const db = last10Digits(b);
  return da.length >= 10 && da === db;
}

export function jobLeadMagicLink(slug: string, claimToken: string, origin?: string): string {
  const base = (origin || resolvePublicAppOrigin() || "https://www.rankbotapp.com").replace(/\/$/, "");
  return `${base}/t/${encodeURIComponent(slug)}?job=${encodeURIComponent(claimToken)}`;
}

async function shopOwnerPhone(sql: Sql, shopId: string): Promise<string> {
  const rows = await sql<{
    notification_phone: string | null;
    notify_phone: string | null;
    owner_phone: string | null;
  }>`
    select notification_phone, notify_phone, owner_phone from shops where id = ${shopId} limit 1
  `;
  const row = rows[0];
  return (row?.notification_phone || row?.notify_phone || row?.owner_phone || "").trim();
}

async function shopBillingLive(sql: Sql, shopId: string): Promise<boolean> {
  const rows = await sql<{ status: string | null }>`
    select status from shop_billing where shop_id = ${shopId} limit 1
  `.catch(() => [] as { status: string | null }[]);
  const status = (rows[0]?.status || "").toLowerCase();
  return status === "active" || status === "trialing";
}

export async function fireContractorJobLeadSms(input: {
  shopId: string;
  shopName: string;
  slug: string;
  guestPhone: string;
  guestName: string;
  city: string;
  issueSummary: string;
  timeWindow: string;
  claimToken: string;
  isSimulated: boolean;
}): Promise<{ sent: boolean; reason?: string }> {
  if (input.isSimulated) return { sent: false, reason: "simulated" };
  if (parseOutreachMode(env("OUTREACH_MODE")) !== "live") return { sent: false, reason: "outreach_not_live" };
  const sql = await getSql();
  if (
    await destinationSuppressed(sql, {
      leadSlug: input.slug,
      phone: input.guestPhone,
      email: "",
    })
  ) {
    return { sent: false, reason: "suppressed" };
  }
  if (!(await shopBillingLive(sql, input.shopId))) return { sent: false, reason: "billing_inactive" };
  const ownerPhone = await shopOwnerPhone(sql, input.shopId);
  if (!ownerPhone) return { sent: false, reason: "no_owner_phone" };
  const { missingOutreachCredentials, deliverOutreachMessage } = await import("./notify.server");
  if (missingOutreachCredentials().length) return { sent: false, reason: "missing_twilio" };
  const magicLink = jobLeadMagicLink(input.slug, input.claimToken);
  const customerLabel = input.guestName.trim() || input.guestPhone;
  const body = contractorNewJobSms({
    businessName: input.shopName,
    customerLabel,
    city: input.city || "your area",
    issueSummary: input.issueSummary,
    timeWindow: input.timeWindow || "ASAP",
    magicLink,
  });
  const result = await deliverOutreachMessage({
    channel: "sms",
    to: ownerPhone,
    subject: "New job lead",
    body,
  });
  return { sent: result.status === "sent", reason: result.status !== "sent" ? result.detail : undefined };
}

export async function persistMicroCommitStep1(input: {
  shopId: string | null;
  slug: string;
  phone: string;
  issue: string;
  zipOrCity: string;
  mode: string;
  isSimulated: boolean;
  idempotencyKey?: string;
  preferredEmployeeId?: string;
  preferredEmployeeName?: string;
  attributionAnswers?: Record<string, string>;
}): Promise<{ leadId: string; claimToken: string; duplicate?: boolean }> {
  const claimToken = newId("job");
  const claimDeadline = new Date(Date.now() + JOB_LEAD_ESCALATION_MS).toISOString();
  const guestName = `Guest ${input.phone.replace(/\D/g, "").slice(-4) || "lead"}`;
  const answers = mergeJobLeadAnswers(
    input.attributionAnswers ?? {},
    {
      job_lead_status: "pending_slot",
      issue_summary: input.issue,
      zip_or_city: input.zipOrCity,
      claim_token: claimToken,
      claim_deadline_iso: claimDeadline,
      time_window: "Pending",
      preferred_employee_id: input.preferredEmployeeId,
      preferred_employee_name: input.preferredEmployeeName,
    },
  );
  const { recordIntakeLead } = await import("./lifecycle.server");
  const stored = await recordIntakeLead({
    shopId: input.shopId,
    slug: input.slug,
    name: guestName,
    phone: input.phone,
    mode: input.mode,
    answers,
    sourceRoute: `/t/${input.slug}#micro-commit`,
    isSimulated: input.isSimulated,
    idempotencyKey: input.idempotencyKey,
  });
  return { leadId: stored.id, claimToken, duplicate: stored.duplicate };
}

export async function persistSlotLockStep2(input: {
  leadId: string;
  timeWindow: JobLeadTimeWindow | string;
  triageRef?: string;
  isSimulated: boolean;
}): Promise<{ ok: boolean }> {
  const sql = await getSql();
  const rows = await sql<{ contact_meta: unknown }>`
    select contact_meta from consumer_leads where id = ${input.leadId}::uuid limit 1
  `;
  const meta = rows[0]?.contact_meta;
  const metaObj =
    meta && typeof meta === "object" ? (meta as Record<string, unknown>) : { answers: {} };
  const answers =
    metaObj.answers && typeof metaObj.answers === "object"
      ? (metaObj.answers as Record<string, string>)
      : {};
  const claimDeadline = new Date(Date.now() + JOB_LEAD_ESCALATION_MS).toISOString();
  const nextAnswers = mergeJobLeadAnswers(answers, {
    job_lead_status: "slot_locked",
    time_window: input.timeWindow,
    claim_deadline_iso: claimDeadline,
    triage_ref: input.triageRef,
  });
  const { bookingAttributionFromAnswers, bookingAttributionToSqlJson } = await import("./booking-attribution.ts");
  const slotAttr = bookingAttributionFromAnswers(nextAnswers);
  const nextMeta = JSON.stringify({
    ...metaObj,
    answers: nextAnswers,
    is_simulated: input.isSimulated,
  });
  await sql`
    update consumer_leads
    set contact_meta = ${nextMeta}::jsonb,
        trust_window_expires_at = now() + interval '24 hours'
    where id = ${input.leadId}::uuid
  `;
  await sql`
    update appointment_requests
    set attribution_json = ${bookingAttributionToSqlJson(slotAttr)}::jsonb
    where consumer_lead_id = ${input.leadId}::uuid
  `.catch(() => undefined);
  return { ok: true };
}

export async function loadJobLeadByClaimToken(claimToken: string): Promise<{
  leadId: string;
  shopId: string | null;
  slug: string;
  phone: string;
  name: string;
  meta: ReturnType<typeof parseJobLeadMeta>;
} | null> {
  if (!claimToken.trim()) return null;
  const sql = await getSql();
  const rows = await sql<{
    id: string;
    shop_id: string | null;
    contact_phone: string;
    contact_name: string;
    contact_meta: unknown;
    city: string | null;
  }>`
    select id::text as id, shop_id, contact_phone, contact_name, contact_meta, city
    from consumer_leads
    where contact_meta::text like ${`%"claim_token":"${claimToken.replace(/"/g, "")}"%`}
    order by created_at desc
    limit 1
  `.catch(() => []);
  const row = rows[0];
  if (!row) return null;
  const metaRoot = row.contact_meta && typeof row.contact_meta === "object" ? row.contact_meta : {};
  const slug = String((metaRoot as { slug?: string }).slug || "").trim();
  return {
    leadId: row.id,
    shopId: row.shop_id,
    slug,
    phone: row.contact_phone,
    name: row.contact_name,
    meta: parseJobLeadMeta(metaRoot),
  };
}

export async function handleOwnerJobLeadAccept(input: {
  shopId: string;
  from: string;
  body: string;
}): Promise<{ handled: boolean; reply: string }> {
  if (!isOwnerJobAcceptReply(input.body)) return { handled: false, reply: "" };
  const sql = await getSql();
  const ownerPhone = await shopOwnerPhone(sql, input.shopId);
  if (ownerPhone && !phonesMatch(input.from, ownerPhone)) {
    return { handled: false, reply: "" };
  }
  const rows = await sql<{
    id: string;
    contact_phone: string;
    contact_meta: unknown;
  }>`
    select id::text as id, contact_phone, contact_meta
    from consumer_leads
    where shop_id = ${input.shopId}
      and coalesce(is_simulated, false) = false
      and created_at >= now() - interval '6 hours'
      and contact_meta::text like '%job_lead_status%'
    order by created_at desc
    limit 12
  `.catch(() => []);
  const candidate = rows.find((row) => {
    const meta = parseJobLeadMeta(row.contact_meta);
    return meta.job_lead_status !== "ACCEPTED" && (meta.job_lead_status === "slot_locked" || meta.job_lead_status === "pending_slot");
  });
  if (!candidate) return { handled: true, reply: "No open job lead to accept. Check the dashboard." };
  const meta = parseJobLeadMeta(candidate.contact_meta);
  const metaRoot =
    candidate.contact_meta && typeof candidate.contact_meta === "object"
      ? (candidate.contact_meta as Record<string, unknown>)
      : {};
  const answers =
    metaRoot.answers && typeof metaRoot.answers === "object"
      ? (metaRoot.answers as Record<string, string>)
      : {};
  const nextMeta = JSON.stringify({
    ...metaRoot,
    answers: mergeJobLeadAnswers(answers, {
      job_lead_status: "ACCEPTED",
      accepted_at: new Date().toISOString(),
    }),
  });
  await sql`
    update consumer_leads set contact_meta = ${nextMeta}::jsonb where id = ${candidate.id}::uuid
  `;
  await sql`
    update appointment_requests
    set status = 'booked'
    where consumer_lead_id = ${candidate.id}::uuid and status in ('new', 'reviewed')
  `.catch(() => undefined);

  const shopRows = await sql<{ name: string }>`select name from shops where id = ${input.shopId} limit 1`;
  const shopName = shopRows[0]?.name || "Your contractor";
  const homeownerBody = homeownerAcceptedSms({
    businessName: shopName,
    timeWindow: meta.time_window || "visit",
  });

  let reply = "Accepted. We'll text the homeowner now.";
  if (parseOutreachMode(env("OUTREACH_MODE")) === "live" && candidate.contact_phone) {
    const suppressed = await destinationSuppressed(sql, {
      leadSlug: "",
      phone: candidate.contact_phone,
      email: "",
    });
    const { deliverOutreachMessage, missingOutreachCredentials } = await import("./notify.server");
    if (!suppressed && !missingOutreachCredentials().length) {
      const sent = await deliverOutreachMessage({
        channel: "sms",
        to: candidate.contact_phone,
        subject: "Slot confirmed",
        body: homeownerBody,
      });
      reply = sent.status === "sent" ? "Accepted. Homeowner notified." : "Accepted. Could not text homeowner yet.";
    }
  }
  return { handled: true, reply };
}

export async function sweepUnclaimedJobLeads(limit = 20): Promise<{ holds: number; nudges: number }> {
  if (parseOutreachMode(env("OUTREACH_MODE")) !== "live") return { holds: 0, nudges: 0 };
  const { isInsidePlatformSendWindow } = await import("./platform-guards.ts");
  if (!isInsidePlatformSendWindow()) return { holds: 0, nudges: 0 };
  const sql = await getSql();
  const rows = await sql<{
    id: string;
    shop_id: string | null;
    contact_phone: string;
    contact_meta: unknown;
  }>`
    select id::text as id, shop_id, contact_phone, contact_meta
    from consumer_leads
    where coalesce(is_simulated, false) = false
      and shop_id is not null
      and contact_meta::text like '%job_lead_status%'
      and created_at >= now() - interval '24 hours'
    order by created_at desc
    limit ${Math.min(60, Math.max(1, limit * 3))}
  `.catch(() => []);
  const now = Date.now();
  let holds = 0;
  let nudges = 0;
  const { deliverOutreachMessage, missingOutreachCredentials } = await import("./notify.server");
  if (missingOutreachCredentials().length) return { holds: 0, nudges: 0 };

  for (const row of rows) {
    const meta = parseJobLeadMeta(row.contact_meta);
    if (meta.job_lead_status === "ACCEPTED") continue;
    const deadline = meta.claim_deadline_iso ? Date.parse(meta.claim_deadline_iso) : 0;
    if (!deadline || now < deadline) continue;
    if (!row.shop_id || !row.contact_phone) continue;
    const shopRows = await sql<{ name: string }>`select name from shops where id = ${row.shop_id} limit 1`;
    const shopName = shopRows[0]?.name || "Your contractor";

    const metaRoot =
      row.contact_meta && typeof row.contact_meta === "object"
        ? (row.contact_meta as Record<string, unknown>)
        : {};
    const answers =
      metaRoot.answers && typeof metaRoot.answers === "object"
        ? (metaRoot.answers as Record<string, string>)
        : {};

    if (!meta.homeowner_hold_sent_at) {
      const holdBody = homeownerUnclaimedHoldSms({
        businessName: shopName,
        timeWindow: meta.time_window || "visit",
      });
      const sent = await deliverOutreachMessage({
        channel: "sms",
        to: row.contact_phone,
        subject: "Request received",
        body: holdBody,
      });
      if (sent.status === "sent") {
        holds += 1;
        await sql`
          update consumer_leads
          set contact_meta = ${JSON.stringify({
            ...metaRoot,
            answers: mergeJobLeadAnswers(answers, {
              homeowner_hold_sent_at: new Date().toISOString(),
            }),
          })}::jsonb
          where id = ${row.id}::uuid
        `;
      }
    }

    if (!meta.contractor_nudge_sent_at && row.shop_id) {
      const ownerPhone = await shopOwnerPhone(sql, row.shop_id);
      if (ownerPhone) {
        const nudge = `[NUDGE] Job lead still open for ${shopName}. Reply 1 to ACCEPT.`;
        const sent = await deliverOutreachMessage({
          channel: "sms",
          to: ownerPhone,
          subject: "Job lead nudge",
          body: nudge,
        });
        if (sent.status === "sent") {
          nudges += 1;
          await sql`
            update consumer_leads
            set contact_meta = ${JSON.stringify({
              ...metaRoot,
              answers: mergeJobLeadAnswers(answers, {
                contractor_nudge_sent_at: new Date().toISOString(),
              }),
            })}::jsonb
            where id = ${row.id}::uuid
          `;
        }
      }
    }
    if (holds + nudges >= limit) break;
  }
  return { holds, nudges };
}

/** In-app (+ optional SMS) alert for the assigned station when a storefront job lead locks a window. */
export async function alertEmployeeDeskJobLead(input: {
  shopId: string;
  shopName: string;
  leadId: string;
  timeWindow: string;
}): Promise<void> {
  const sql = await getSql();
  const rows = await sql<{ contact_phone: string; contact_name: string; contact_meta: unknown }>`
    select contact_phone, contact_name, contact_meta from consumer_leads where id = ${input.leadId}::uuid limit 1
  `.catch(() => []);
  const row = rows[0];
  if (!row) return;
  const meta = parseJobLeadMeta(row.contact_meta);
  const { resolveShopBookingEmployee, pingEmployeeInbox, employeeSmsAllowed } = await import("./employee-desk.server");
  const desk = await resolveShopBookingEmployee(input.shopId, meta.preferred_employee_id);
  if (!desk) return;
  const issue = meta.issue_summary || "Service request";
  const subject = `New booking · ${input.timeWindow}`;
  const body = `${row.contact_name || "Guest"} (${row.contact_phone}) · ${issue} · ${input.timeWindow}`;
  await pingEmployeeInbox({
    shopId: input.shopId,
    employeeId: desk.employeeId,
    kind: "booking_request",
    subject,
    body,
  });
  const staffRows = await sql<{ phone: string }>`
    select phone from employees where id = ${desk.employeeId} and shop_id = ${input.shopId} limit 1
  `.catch(() => [] as { phone: string }[]);
  const staffPhone = staffRows[0]?.phone?.trim() || "";
  if (!staffPhone) return;
  const smsOk = await employeeSmsAllowed(input.shopId, desk.employeeId, staffPhone);
  if (!smsOk) return;
  const { deliverOutreachMessage } = await import("./notify.server");
  await deliverOutreachMessage({
    channel: "sms",
    to: staffPhone,
    subject,
    body: `[${input.shopName}] ${body}`.slice(0, 1500),
  }).catch(() => undefined);
}