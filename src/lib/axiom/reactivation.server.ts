import { getSql } from "@/lib/db";
import { env } from "@/lib/env.server";
import { appendMessagingNotice } from "./legal-notices";
import { toE164 } from "./notify-target";
import { outreachMayCallProviders, parseOutreachMode } from "./outreach-queue";
import { isInsidePlatformSendWindow } from "./platform-guards";
import {
  REACTIVATION_KIND,
  REACTIVATION_SWEEP_LIMIT,
  evaluateReactivation,
  type ReactivationCandidate,
  type ReactivationSkip,
} from "./reactivation";

type CandidateRow = {
  shop_id: string;
  shop_name: string;
  niche: string | null;
  owner_name: string | null;
  customer_name: string;
  customer_phone: string;
  last_job_at: string;
  service_name: string | null;
  is_simulated: boolean | null;
};

export type ReactivationSweepResult = {
  quiet: boolean;
  mode: "simulation" | "live";
  scanned: number;
  sent: number;
  simulated: number;
  failed: number;
  skipped: Partial<Record<ReactivationSkip, number>>;
};

/**
 * Past-customer reactivation sweep: one plain-text check-in to customers whose most recent
 * completed job is >= 180 days old and who have nothing booked since.
 *
 * - Honors OUTREACH_MODE (simulation never calls Twilio).
 * - Holds entirely outside 08:00-20:00 platform-local time.
 * - Skips STOP / outreach_suppressions, simulated rows, axiom-verify shops, and 555 numbers.
 * - At most one reactivation text per customer per 180 days (companion_conversations kind).
 *
 * Not on the cron yet; call from /api/outreach/cron (or a dedicated job) when enabled.
 */
export async function sweepPastCustomerReactivation(input: {
  limit?: number;
  now?: Date;
  shopId?: string;
} = {}): Promise<ReactivationSweepResult> {
  const now = input.now ?? new Date();
  const mode = parseOutreachMode(env("OUTREACH_MODE"));
  const result: ReactivationSweepResult = { quiet: false, mode, scanned: 0, sent: 0, simulated: 0, failed: 0, skipped: {} };
  if (!isInsidePlatformSendWindow(now)) return { ...result, quiet: true };

  const limit = Math.max(1, Math.min(200, input.limit ?? REACTIVATION_SWEEP_LIMIT));
  const shopId = input.shopId?.trim() || "";
  const sql = await getSql();
  const rows = await sql<CandidateRow>`
    with ranked as (
      select distinct on (a.shop_id, right(regexp_replace(a.customer_phone, '\\D', '', 'g'), 10))
        a.shop_id, a.customer_name, a.customer_phone, a.starts_at, sv.name as service_name,
        coalesce(a.is_simulated, false) as is_simulated,
        right(regexp_replace(a.customer_phone, '\\D', '', 'g'), 10) as digits
      from appointments a
      left join services sv on sv.id = a.service_id
      where a.status = 'completed'
        and a.customer_phone <> ''
        and (${shopId} = '' or a.shop_id = ${shopId})
      order by a.shop_id, right(regexp_replace(a.customer_phone, '\\D', '', 'g'), 10), a.starts_at desc
    )
    select
      r.shop_id, s.name as shop_name, s.niche,
      (select e.display_name from employees e where e.shop_id = r.shop_id order by e.created_at asc limit 1) as owner_name,
      r.customer_name, r.customer_phone, r.starts_at::text as last_job_at, r.service_name, r.is_simulated
    from ranked r
    join shops s on s.id = r.shop_id
    where r.starts_at <= ${now.toISOString()}::timestamptz - interval '180 days'
      and s.slug not like ${"axiom-verify-%"}
      and not exists (
        select 1 from appointments n
        where n.shop_id = r.shop_id
          and right(regexp_replace(n.customer_phone, '\\D', '', 'g'), 10) = r.digits
          and n.starts_at > ${now.toISOString()}::timestamptz - interval '180 days'
      )
      and not exists (
        select 1 from companion_conversations c
        where c.shop_id = r.shop_id
          and c.kind = ${REACTIVATION_KIND}
          and right(regexp_replace(c.to_phone, '\\D', '', 'g'), 10) = r.digits
          and c.created_at > ${now.toISOString()}::timestamptz - interval '180 days'
      )
    order by r.starts_at asc
    limit ${limit}
  `.catch(() => [] as CandidateRow[]);

  const { isSuppressed } = await import("./lifecycle.server");
  const twilio = outreachMayCallProviders(mode) ? await import("./twilio-booking.server") : null;

  for (const row of rows) {
    result.scanned += 1;
    const phone = toE164(row.customer_phone) || row.customer_phone.trim();
    const owner = (row.owner_name || "").trim();
    const candidate: ReactivationCandidate = {
      shopId: row.shop_id,
      shopName: row.shop_name,
      niche: row.niche,
      ownerName: /^owner$/i.test(owner) ? "" : owner,
      customerName: row.customer_name,
      customerPhone: phone,
      lastJobAt: row.last_job_at,
      lastService: row.service_name && !/^service call$/i.test(row.service_name) ? row.service_name : "",
      isSimulated: row.is_simulated === true,
      optedOut: await isSuppressed("", phone),
    };
    const decision = evaluateReactivation(candidate, now);
    if (!decision.send) {
      result.skipped[decision.reason] = (result.skipped[decision.reason] ?? 0) + 1;
      continue;
    }
    if (!twilio) {
      result.simulated += 1;
      continue;
    }
    const text = appendMessagingNotice(decision.body, "sms");
    const sent = await twilio.sendSms(phone, text).catch(() => ({ ok: false, sid: undefined, detail: "send failed" }));
    await twilio.persistConversation({
      shopId: row.shop_id,
      channel: "sms",
      direction: "outbound",
      fromPhone: "",
      toPhone: phone,
      body: text,
      status: sent.ok ? "sent" : "failed",
      providerRef: sent.sid,
      kind: REACTIVATION_KIND,
    });
    if (sent.ok) result.sent += 1;
    else result.failed += 1;
  }
  return result;
}
