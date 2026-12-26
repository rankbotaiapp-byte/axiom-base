import { getSql } from "@/lib/db";
import { newId } from "@/lib/utils";
import {
  decideDispatch,
  isRateLimited,
  nextDayHold,
  remainingDailyCap,
  OUTREACH_EMAIL_DAILY_CAP,
  OUTREACH_SMS_DAILY_CAP,
  type OutreachQueueChannel,
} from "./outreach-scheduler";
import { canDispatchNow, evaluateDispatchGate, getNextTrickleDelayMs } from "./autopilot-limits.ts";
import { parseOutreachMode } from "./outreach-queue";
import { destinationSuppressed, setLeadOutreachStatus } from "./outreach-suppression.server";
import { env } from "@/lib/env.server";

type Sql = Awaited<ReturnType<typeof getSql>>;

export type QueueLead = {
  businessName: string;
  phone?: string;
  email?: string;
  niche: string;
  channel: OutreachQueueChannel;
  leadSlug?: string;
  campaignId?: string;
};

async function sentToday(sql: Sql, channel: OutreachQueueChannel): Promise<number> {
  try {
    const rows = await sql<{ n: number }>`
      select count(*)::int as n
      from outreach_queue
      where channel = ${channel}
        and status = 'sent'
        and sent_at >= (date_trunc('day', now() at time zone 'America/Los_Angeles') at time zone 'America/Los_Angeles')
    `;
    return Number(rows[0]?.n ?? 0) || 0;
  } catch {
    return 0;
  }
}

async function pendingToday(sql: Sql, channel: OutreachQueueChannel): Promise<number> {
  try {
    const rows = await sql<{ n: number }>`
      select count(*)::int as n
      from outreach_queue
      where channel = ${channel}
        and status = 'pending'
        and (btrim(coalesce(niche, '')) = '' or lower(niche) in ('plumbing', 'emergency plumbing'))
        and scheduled_for < ((date_trunc('day', now() at time zone 'America/Los_Angeles') + interval '1 day') at time zone 'America/Los_Angeles')
    `;
    return Number(rows[0]?.n ?? 0) || 0;
  } catch {
    return 0;
  }
}

export async function occupancyToday(sql: Sql, channel: OutreachQueueChannel) {
  const sent = await sentToday(sql, channel);
  const pending = await pendingToday(sql, channel);
  const used = sent + pending;
  return { sent, pending, used, remaining: remainingDailyCap(used, channel) };
}

/** Fill remaining Pacific-day room with jittered plumbing rows. No-op at cap. */
export async function ensureDailyPlumbingOutreach(sql?: Sql): Promise<number> {
  const { isDatasetChunkPaused } = await import("./self-correction.server");
  if (await isDatasetChunkPaused()) return 0;
  const db = sql ?? (await getSql());
  const sms = await occupancyToday(db, "sms");
  const email = await occupancyToday(db, "email");
  const want = sms.remaining + email.remaining;
  if (want <= 0) return 0;

  const { tradeTypeMatchersForNiche, OUTREACH_ACTIVE_VERTICAL } = await import("./outreach-niche-batch");
  const { hasListedPhone } = await import("./autopilot");
  const matchers = tradeTypeMatchersForNiche(OUTREACH_ACTIVE_VERTICAL);
  type Row = { lead_slug: string; business_name: string; contact_email: string | null; contact_phone: string | null };
  let rows: Row[] = [];
  try {
    rows = await db<Row>`
      select lead_slug, business_name, contact_email, contact_phone
      from preloaded_leads
      where claimed = false
        and (
          lower(trade_type) = any(string_to_array(${matchers.join("|")}, '|'))
          or lower(btrim(coalesce(trade_label, ''))) = any(string_to_array(${matchers.join("|")}, '|'))
        )
        and (btrim(coalesce(contact_email, '')) <> '' or btrim(coalesce(contact_phone, '')) <> '')
        and lead_slug not in (
          select lead_slug from outreach_queue where btrim(lead_slug) <> ''
        )
      order by county asc, lead_slug asc
      limit ${want + 8}
    `;
  } catch {
    return 0;
  }

  const batch: QueueLead[] = [];
  let smsLeft = sms.remaining;
  let emailLeft = email.remaining;
  for (const row of rows) {
    const phone = (row.contact_phone ?? "").trim();
    const emailAddr = (row.contact_email ?? "").trim();
    const smsOk = hasListedPhone(phone) && smsLeft > 0;
    const emailOk = emailAddr.includes("@") && emailLeft > 0;
    if (smsOk) {
      batch.push({
        businessName: row.business_name,
        phone,
        email: emailAddr,
        niche: "plumbing",
        channel: "sms",
        leadSlug: row.lead_slug,
      });
      smsLeft -= 1;
    } else if (emailOk) {
      batch.push({
        businessName: row.business_name,
        phone,
        email: emailAddr,
        niche: "plumbing",
        channel: "email",
        leadSlug: row.lead_slug,
      });
      emailLeft -= 1;
    }
    if (smsLeft <= 0 && emailLeft <= 0) break;
  }
  return enqueueOutreachBatch(db, batch);
}

export async function enqueueOutreachBatch(sql: Sql, leads: QueueLead[], start = new Date()): Promise<number> {
  if (leads.length === 0) return 0;
  const times: Date[] = [];
  let cursor = start.getTime();
  for (let i = 0; i < leads.length; i += 1) {
    cursor += getNextTrickleDelayMs();
    times.push(new Date(cursor));
  }
  let n = 0;
  for (let i = 0; i < leads.length; i += 1) {
    const lead = leads[i]!;
    const when = times[i]!.toISOString();
    try {
      await sql`
        insert into outreach_queue (
          id, business_name, phone, email, niche, channel, status, scheduled_for, lead_slug, campaign_id
        ) values (
          ${newId("oq")},
          ${lead.businessName.slice(0, 160)},
          ${(lead.phone ?? "").slice(0, 40)},
          ${(lead.email ?? "").slice(0, 160)},
          ${"plumbing"},
          ${lead.channel},
          ${"pending"},
          ${when},
          ${(lead.leadSlug ?? "").slice(0, 120)},
          ${(lead.campaignId ?? "").slice(0, 80)}
        )
      `;
      n += 1;
    } catch (err) {
      const message = err instanceof Error ? err.message : "";
      if (/does not exist/i.test(message)) return n;
      console.error("[outreach-queue] enqueue row", {
        rowId: lead.leadSlug,
        message,
        stack: err instanceof Error ? err.stack : undefined,
      });
    }
  }
  return n;
}

export async function processOutreachQueue(sql?: Sql): Promise<{
  processed: number;
  sent: number;
  failed: number;
  rateLimited: number;
}> {
  const db = sql ?? (await getSql());
  const tallies = { processed: 0, sent: 0, failed: 0, rateLimited: 0 };
  const { isDatasetChunkPaused } = await import("./self-correction.server");
  if (await isDatasetChunkPaused()) return tallies;
  let smsSent = await sentToday(db, "sms");
  let emailSent = await sentToday(db, "email");
  const mode = parseOutreachMode(env("OUTREACH_MODE"));
  const { trickleLiveArmed, recordInteractionEvent } = await import("./outreach-live-optimizer.server");
  const { TRICKLE_CAMPAIGN_PREFIX } = await import("./outreach-live-optimizer");
  const trickleArmed = await trickleLiveArmed(db).catch(() => false);
  const trickleLike = `${TRICKLE_CAMPAIGN_PREFIX}%`;

  let due: Array<{
    id: string;
    channel: string;
    business_name: string;
    phone: string;
    email: string;
    niche: string;
    lead_slug: string;
    campaign_id: string;
    subject: string;
    body: string;
    variant_key: string;
    touch_step: number;
  }> = [];
  try {
    due = await db`
      select id, channel, business_name, phone, email, niche, lead_slug, campaign_id,
             coalesce(subject, '') as subject, coalesce(body, '') as body,
             coalesce(variant_key, '') as variant_key, coalesce(touch_step, 1)::int as touch_step
      from outreach_queue
      where status in ('pending', 'rate_limited') and scheduled_for <= now()
        and (
          (campaign_id not like ${trickleLike}
            and (btrim(coalesce(niche, '')) = '' or lower(niche) in ('plumbing', 'emergency plumbing')))
          or (${trickleArmed} and campaign_id like ${trickleLike})
        )
      order by scheduled_for asc
      limit 20
    `;
  } catch (err) {
    const message = err instanceof Error ? err.message : "";
    if (/does not exist/i.test(message)) return tallies;
    // Pre-0121 snapshot: no subject/body/variant columns yet.
    if (/column/i.test(message)) {
      due = (
        await db<{ id: string; channel: string; business_name: string; phone: string; email: string; niche: string; lead_slug: string; campaign_id: string }>`
          select id, channel, business_name, phone, email, niche, lead_slug, campaign_id
          from outreach_queue
          where status in ('pending', 'rate_limited') and scheduled_for <= now()
            and (btrim(coalesce(niche, '')) = '' or lower(niche) in ('plumbing', 'emergency plumbing'))
            -- Degraded path never releases trickle rows: those need the Step 3 fire gate.
            and campaign_id not like ${trickleLike}
          order by scheduled_for asc
          limit 20
        `
      ).map((row) => ({ ...row, subject: "", body: "", variant_key: "", touch_step: 0 }));
    } else {
      throw err;
    }
  }

  const lastRow = await db<{ sent_at: unknown }>`
    select sent_at from outreach_queue
    where sent_at is not null and status = 'sent'
    order by sent_at desc
    limit 1
  `.catch(() => [] as { sent_at: unknown }[]);
  let lastSentAt: Date | string | null =
    lastRow[0]?.sent_at instanceof Date
      ? lastRow[0].sent_at
      : lastRow[0]?.sent_at != null
        ? String(lastRow[0].sent_at)
        : null;

  // Trickle rows keep their own spacing even after a quiet-hours hold bunches them at window open.
  let trickleSpacingMs = 0;
  let lastTrickleSentMs = 0;
  if (trickleArmed && due.some((row) => row.campaign_id.startsWith(TRICKLE_CAMPAIGN_PREFIX))) {
    const { readRuntimeSettings } = await import("./outreach-live-optimizer.server");
    trickleSpacingMs = (await readRuntimeSettings(db)).trickleIntervalMinutes * 60_000;
    const lastTrickle = await db<{ sent_at: unknown }>`
      select max(sent_at) as sent_at from outreach_queue
      where status = 'sent' and campaign_id like ${trickleLike}
    `.catch(() => [] as { sent_at: unknown }[]);
    const raw = lastTrickle[0]?.sent_at;
    lastTrickleSentMs = raw instanceof Date ? raw.getTime() : raw ? Date.parse(String(raw)) || 0 : 0;
  }

  const now = new Date();
  for (const row of due) {
    const isTrickle = row.campaign_id.startsWith(TRICKLE_CAMPAIGN_PREFIX);
    if (isTrickle && now.getTime() - lastTrickleSentMs < trickleSpacingMs) {
      continue;
    }
    // `trickleArmed` was read before the loop; a disarm can land mid-tick, so re-check
    // right before releasing a trickle row (spacing keeps this to ~one read per tick).
    if (isTrickle && !(await trickleLiveArmed(db).catch(() => false))) {
      continue;
    }
    tallies.processed += 1;
    const channel: OutreachQueueChannel = row.channel === "sms" ? "sms" : "email";
    const used = channel === "sms" ? smsSent : emailSent;
    const gateInput = {
      now,
      channel,
      smsSentToday: smsSent,
      emailSentToday: emailSent,
      lastSentAt,
    };
    if (!canDispatchNow(gateInput)) {
      const gate = evaluateDispatchGate(gateInput);
      if (gate.reason === "trickle_gap") break;
      const hold = (gate.retryAt ?? nextDayHold(now)).toISOString();
      const cap = gate.reason === "sms_cap" || gate.reason === "email_cap" || decisionRateLimited(channel, used);
      await db`
        update outreach_queue
        set status = ${cap ? "rate_limited" : "pending"},
            scheduled_for = ${hold},
            detail = ${holdReason(gate.reason, channel)}
        where id = ${row.id} and status in ('pending', 'rate_limited')
      `;
      if (cap) tallies.rateLimited += 1;
      continue;
    }
    const decision = decideDispatch(channel, used);
    if (decision.status === "rate_limited" || isRateLimited(used, channel)) {
      const hold = nextDayHold(now).toISOString();
      await db`
        update outreach_queue
        set status = 'rate_limited',
            scheduled_for = ${hold},
            detail = ${`Held: daily ${channel} cap reached`}
        where id = ${row.id} and status in ('pending', 'rate_limited')
      `;
      tallies.rateLimited += 1;
      continue;
    }

    // STOP / bounce / complaint can land between queueing and release.
    const appOrigin = (env("NEXT_PUBLIC_APP_URL") || "http://127.0.0.1:3000").replace(/\/$/, "");
    const { assertSmokeTestMayDispatch } = await import("./smoke-test-cohort.server");
    const smokeGate = await assertSmokeTestMayDispatch(db, row.lead_slug, appOrigin);
    if (!smokeGate.ok) {
      await db`
        update outreach_queue
        set status = 'draft', detail = ${smokeGate.reason.slice(0, 200)}
        where id = ${row.id} and status in ('pending', 'rate_limited')
      `;
      tallies.failed += 1;
      continue;
    }

    const { assertOutreachDistributionMayDispatch } = await import("./distribution-outreach-gate.server");
    const distGate = await assertOutreachDistributionMayDispatch(db, row.id, channel);
    if (!distGate.ok) {
      await db`
        update outreach_queue
        set status = 'draft', approval_state = 'draft', detail = ${distGate.reason.slice(0, 200)}
        where id = ${row.id} and status in ('pending', 'rate_limited')
      `;
      continue;
    }

    if (await destinationSuppressed(db, { leadSlug: row.lead_slug, phone: row.phone, email: row.email })) {
      await db`
        update outreach_queue
        set status = 'failed', detail = ${"Suppressed: opt-out, bounce, reply or quarantine"}
        where id = ${row.id} and status in ('pending', 'rate_limited')
      `;
      await setLeadOutreachStatus(db, row.lead_slug, "suppressed");
      tallies.failed += 1;
      continue;
    }

    let status: "sent" | "failed" = "sent";
    let detail = mode === "live" ? "Queued for live provider" : "Simulation — not sent to a carrier";
    if (mode === "live") {
      try {
        const { missingOutreachCredentials, deliverOutreachMessage } = await import("./notify.server");
        const missing = missingOutreachCredentials();
        if (missing.length) {
          status = "failed";
          detail = `Live outreach needs ${missing.join(", ")}`;
        } else {
          const to = channel === "sms" ? row.phone : row.email;
          const { withBatchTimeout, ENGINE_PROVIDER_TIMEOUT_MS } = await import("./outbound-engine");
          // Daily Cockpit leads: send the exact approved email (hero, CTA, footer, one-click unsubscribe).
          const plumbingNiche = /plumb/i.test(row.niche || "");
          const cockpit =
            channel === "email" && row.touch_step === 1 && row.lead_slug && !plumbingNiche
              ? await import("./daily-cockpit.server").then((mod) => mod.cockpitEmailForSend(db, row.lead_slug))
              : null;
          let subject = cockpit?.subject || row.subject || `${row.business_name} · Axiom`;
          let body = cockpit?.text || row.body || "";
          if (!body.trim() && plumbingNiche) {
            const { resolvePublicAppOrigin } = await import("./public-app-url");
            const { tenantPreviewUrl } = await import("./preview-link");
            const { loadPreloadedLeadOutreachEnrichment } = await import("./preloaded-lead-outreach.server");
            const { renderEmergencyPlumbingEmail, renderEmergencyPlumbingSms } = await import(
              "./emergency-plumbing-outreach"
            );
            const enrich = row.lead_slug
              ? await loadPreloadedLeadOutreachEnrichment(db, row.lead_slug)
              : null;
            const origin = resolvePublicAppOrigin(env("NEXT_PUBLIC_APP_URL") || "");
            const preview =
              tenantPreviewUrl(origin, {
                businessName: row.business_name,
                tradeType: "plumbing",
                leadSlug: row.lead_slug,
                county: enrich?.county ?? "",
                city: enrich?.city ?? "",
              }) || "";
            const touch = (row.touch_step === 3 ? 3 : row.touch_step === 2 ? 2 : 1) as 1 | 2 | 3;
            const leadId = row.lead_slug || row.business_name;
            const personalize = {
              businessName: row.business_name,
              firstName: enrich?.contactName,
              city: enrich?.city,
              previewUrl: preview,
              leadId,
              leadSlug: row.lead_slug,
              reviewScore: enrich?.reviewScore ?? null,
              reviewCount: enrich?.reviewCount ?? null,
              hasWebsite: enrich?.hasWebsite ?? null,
              website: enrich?.website ?? "",
            };
            if (channel === "sms") {
              body = renderEmergencyPlumbingSms(personalize);
              subject = "";
            } else {
              const mail = renderEmergencyPlumbingEmail(touch, personalize);
              subject = mail.subject;
              body = mail.text;
            }
            const { finalizeOutreachBody } = await import("./legal-notices");
            body = finalizeOutreachBody(body, channel);
          }
          if (!body.trim()) body = `Hi — ${row.business_name} has a booking page ready.`;
          const { resolvePublicAppOrigin } = await import("./public-app-url");
          const { tenantPreviewUrl } = await import("./preview-link");
          const origin = resolvePublicAppOrigin(env("NEXT_PUBLIC_APP_URL") || "");
          const previewUrl =
            tenantPreviewUrl(origin, {
              businessName: row.business_name,
              tradeType: row.niche || "",
              county: "",
              leadSlug: row.lead_slug,
            }) ?? "";
          let posterUrl: string | undefined;
          let unsubscribeUrl = cockpit?.unsubscribeUrl;
          if (plumbingNiche && channel === "email") {
            const { plumberEmailHero } = await import("./plumber-enrichment.server");
            posterUrl = (await plumberEmailHero(db, row.lead_slug, origin)).url || undefined;
            if (!unsubscribeUrl && row.email) {
              const { unsubscribeUrlFor } = await import("./daily-cockpit.server");
              unsubscribeUrl = unsubscribeUrlFor(row.email, origin) || undefined;
            }
          }
          const result = await withBatchTimeout(
            deliverOutreachMessage({
              channel,
              to,
              subject,
              body,
              previewUrl: previewUrl || undefined,
              businessName: row.business_name,
              html: plumbingNiche ? undefined : cockpit?.html,
              unsubscribeUrl,
              posterUrl,
            }),
            ENGINE_PROVIDER_TIMEOUT_MS,
            `provider ${channel} ${row.id}`,
          );
          if (result.status !== "sent") {
            status = "failed";
            detail = result.detail || result.status;
          }
        }
      } catch (err) {
        status = "failed";
        detail = err instanceof Error ? err.message.slice(0, 200) : "send failed";
      }
    }
    const sentAt = status === "sent" ? new Date().toISOString() : null;
    await db`
      update outreach_queue
      set status = ${status},
          sent_at = ${sentAt},
          detail = ${detail.slice(0, 400)}
      where id = ${row.id} and status in ('pending', 'rate_limited')
    `;
    if (status === "sent") {
      tallies.sent += 1;
      lastSentAt = sentAt;
      if (mode === "live" && channel === "email" && row.touch_step === 1 && row.lead_slug) {
        await import("./daily-cockpit.server").then((mod) => mod.markCockpitEmailed(db, row.lead_slug)).catch(() => undefined);
      }
      if (mode === "live" && row.lead_slug) await setLeadOutreachStatus(db, row.lead_slug, "sent");
      if (row.lead_slug) {
        await recordInteractionEvent({
          leadId: row.lead_slug,
          businessName: row.business_name,
          niche: row.niche,
          channel,
          variantKey: row.variant_key,
          eventType: "sent",
          payloadSnippet: row.body || row.subject || detail,
          isSimulated: mode !== "live",
        });
      }
      if (channel === "sms") smsSent += 1;
      else emailSent += 1;
    } else {
      tallies.failed += 1;
    }
    // One outbound per tick; remainder waits the 45–90s human gap.
    break;
  }

  return tallies;
}

export { destinationSuppressed };

function decisionRateLimited(channel: OutreachQueueChannel, used: number): boolean {
  return decideDispatch(channel, used).status === "rate_limited" || isRateLimited(used, channel);
}

function holdReason(reason: string, channel: OutreachQueueChannel): string {
  if (reason === "weekend") return "Held: weekend dispatch blocked.";
  if (reason === "outside_window") return "Held: outside 8:00 AM–12:00 PM window.";
  if (reason === "sms_cap" || reason === "email_cap") return `Held: daily ${channel} cap reached`;
  return `Held: ${reason}`;
}

export async function readOutreachCapSnapshot(sql?: Sql) {
  const db = sql ?? (await getSql());
  const sms = await occupancyToday(db, "sms");
  const email = await occupancyToday(db, "email");
  return {
    smsSentToday: sms.sent,
    emailSentToday: email.sent,
    smsPendingToday: sms.pending,
    emailPendingToday: email.pending,
    smsRemaining: sms.remaining,
    emailRemaining: email.remaining,
    smsDailyCap: OUTREACH_SMS_DAILY_CAP,
    emailDailyCap: OUTREACH_EMAIL_DAILY_CAP,
  };
}
