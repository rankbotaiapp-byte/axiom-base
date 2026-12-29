import "server-only";

import { getSql } from "@/lib/db";
import { env } from "@/lib/env.server";
import { assertAutopilotDesk } from "./autopilot.server";
import { classifyLeadOutreachChannel } from "./outreach-routing";
import { morningPreloadRowExcluded } from "./morning-outreach-preload-guards";
import { renderMorningOutreachEmail, renderMorningOutreachSms } from "./morning-outreach-copy";
import { destinationSuppressed, setLeadOutreachStatus } from "./outreach-suppression.server";
import { parseOutreachMode } from "./outreach-queue";

export const MORNING_OUTREACH_TENANT_SLUG = "axiom-morning";
export const MORNING_EMAIL_DAILY_CAP = 25;
export const MORNING_SMS_DAILY_CAP = 15;
const SEND_DELAY_MS = 1200;

type Sql = Awaited<ReturnType<typeof getSql>>;

export function pacificBatchDateIso(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(now);
}

function missingTable(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return /does not exist|relation.*tenant_leads/i.test(message);
}

export type MorningOutreachSnapshot = {
  batchDate: string;
  simulation: boolean;
  emailReady: number;
  smsReady: number;
  skipped: number;
  smsCopyBlock: string;
};

type TenantLeadRow = {
  id: string;
  business_name: string;
  email: string | null;
  phone: string | null;
  lead_slug: string | null;
  niche: string | null;
  city: string | null;
  phone_line: string | null;
  sms_opt_in: boolean | null;
  recommended_channel: string | null;
  contact_name: string | null;
};

type PreloadedCandidate = {
  lead_slug: string;
  business_name: string;
  contact_email: string;
  contact_phone: string;
  phone_line: string | null;
  line_type: string | null;
  niche: string | null;
  trade_type: string | null;
  city: string | null;
  outreach_status: string | null;
  smoke_test_batch: string | null;
};

async function loadEligiblePreloaded(sql: Sql, limit: number): Promise<PreloadedCandidate[]> {
  const queryFull = () => sql<PreloadedCandidate>`
    select lead_slug, business_name,
           coalesce(contact_email, '') as contact_email,
           coalesce(contact_phone, '') as contact_phone,
           coalesce(phone_line, '') as phone_line,
           coalesce(line_type, 'unknown') as line_type,
           coalesce(niche, trade_type, '') as niche,
           coalesce(trade_type, '') as trade_type,
           coalesce(city, '') as city,
           coalesce(outreach_status, '') as outreach_status,
           nullif(btrim(coalesce(smoke_test_batch, '')), '') as smoke_test_batch
    from preloaded_leads
    where claimed = false
      and coalesce(active, true) = true
      and lower(btrim(coalesce(outreach_status, ''))) <> 'draft'
      and btrim(coalesce(smoke_test_batch, '')) = ''
      and (
        btrim(coalesce(contact_email, '')) <> ''
        or length(regexp_replace(coalesce(contact_phone, ''), '\\D', '', 'g')) >= 10
      )
    order by coalesce(prime_score, 0) desc nulls last, lead_slug asc
    limit ${limit}
  `;
  const queryFallback = () => sql<PreloadedCandidate>`
    select lead_slug, business_name,
           coalesce(contact_email, '') as contact_email,
           coalesce(contact_phone, '') as contact_phone,
           coalesce(phone_line, '') as phone_line,
           'unknown' as line_type,
           coalesce(niche, trade_type, '') as niche,
           coalesce(trade_type, '') as trade_type,
           coalesce(city, '') as city,
           coalesce(outreach_status, '') as outreach_status,
           null as smoke_test_batch
    from preloaded_leads
    where claimed = false
      and lower(btrim(coalesce(outreach_status, ''))) <> 'draft'
      and (
        btrim(coalesce(contact_email, '')) <> ''
        or length(regexp_replace(coalesce(contact_phone, ''), '\\D', '', 'g')) >= 10
      )
    order by lead_slug asc
    limit ${limit}
  `;
  try {
    return await queryFull();
  } catch (err) {
    const message = err instanceof Error ? err.message : "";
    if (/prime_score|line_type|outreach_status|active|smoke_test_batch/i.test(message)) {
      try {
        return await queryFallback();
      } catch {
        return [];
      }
    }
    return [];
  }
}

/**
 * Idempotent nightly refresh: classify eligible preloaded leads into tenant_leads lanes.
 */
export async function preloadMorningOutreachBatch(sql?: Sql): Promise<{
  batchDate: string;
  classified: number;
  email: number;
  sms: number;
  skip: number;
}> {
  const db = sql ?? (await getSql());
  const batchDate = pacificBatchDateIso();
  let emailCount = 0;
  let smsCount = 0;
  let skipCount = 0;
  let classified = 0;

  const candidates = await loadEligiblePreloaded(db, 400);

  for (const row of candidates) {
    if (emailCount >= MORNING_EMAIL_DAILY_CAP && smsCount >= MORNING_SMS_DAILY_CAP) break;

    const slug = row.lead_slug.trim();
    if (!slug) continue;

    const preloadExcluded = morningPreloadRowExcluded({
      contactPhone: row.contact_phone,
      outreachStatus: row.outreach_status,
      smokeTestBatch: row.smoke_test_batch,
    });
    if (preloadExcluded.excluded) {
      skipCount += 1;
      continue;
    }

    const suppressed = await destinationSuppressed(db, {
      leadSlug: slug,
      phone: row.contact_phone,
      email: row.contact_email,
    });
    const status = String(row.outreach_status ?? "").trim().toLowerCase();
    const alreadyContacted = ["sent", "replied", "contacted", "emailed"].includes(status);

    let { channel, reason } = classifyLeadOutreachChannel({
      email: row.contact_email,
      phone: row.contact_phone,
      phoneLine: row.phone_line,
      lineType: row.line_type,
      smsOptIn: false,
      optedOut: status === "opted_out" || status === "suppressed",
      alreadyContacted,
      quarantined: suppressed,
    });

    if (channel === "email" && emailCount >= MORNING_EMAIL_DAILY_CAP) continue;
    if (channel === "sms" && smsCount >= MORNING_SMS_DAILY_CAP) continue;
    if (channel === "skip") {
      skipCount += 1;
      continue;
    }
    classified += 1;

    try {
      const existing = await db<{ id: string; status: string; outreach_batch_date: string | null }>`
        select id, status, outreach_batch_date::text as outreach_batch_date
        from tenant_leads
        where tenant_slug = ${MORNING_OUTREACH_TENANT_SLUG} and lead_slug = ${slug}
        limit 1
      `;
      const prior = existing[0];
      if (prior?.status === "contacted") continue;

      if (prior) {
        await db`
          update tenant_leads set
            recommended_channel = ${channel},
            channel_reason = ${reason},
            outreach_batch_date = ${batchDate}::date,
            business_name = ${row.business_name},
            phone = nullif(btrim(${row.contact_phone}), ''),
            email = nullif(btrim(${row.contact_email}), ''),
            niche = ${row.niche || row.trade_type || ""},
            city = ${row.city || ""},
            phone_line = ${row.phone_line || ""},
            status = 'new'
          where id = ${prior.id}::uuid
        `;
      } else {
        await db`
          insert into tenant_leads (
            tenant_slug, business_name, category, phone, email, status, lead_slug,
            niche, city, phone_line, recommended_channel, channel_reason, outreach_batch_date, scanned_on
          ) values (
            ${MORNING_OUTREACH_TENANT_SLUG},
            ${row.business_name},
            ${row.trade_type || row.niche || "trade"},
            nullif(btrim(${row.contact_phone}), ''),
            nullif(btrim(${row.contact_email}), ''),
            'new',
            ${slug},
            ${row.niche || row.trade_type || ""},
            ${row.city || ""},
            ${row.phone_line || ""},
            ${channel},
            ${reason},
            ${batchDate}::date,
            ${batchDate}::date
          )
        `;
      }

      if (channel === "email") emailCount += 1;
      if (channel === "sms") smsCount += 1;
    } catch (err) {
      if (missingTable(err)) {
        return { batchDate, classified: 0, email: 0, sms: 0, skip: 0 };
      }
    }
  }

  const totals = await countBatch(db, batchDate);
  return {
    batchDate,
    classified,
    email: totals.emailReady,
    sms: totals.smsReady,
    skip: totals.skipped,
  };
}

async function loadBatchRows(sql: Sql, channel: "email" | "sms", batchDate: string): Promise<TenantLeadRow[]> {
  try {
    return await sql<TenantLeadRow>`
      select t.id, t.business_name, t.email, t.phone, t.lead_slug, t.niche, t.city, t.phone_line, t.sms_opt_in,
             t.recommended_channel, coalesce(p.contact_name, '') as contact_name
      from tenant_leads t
      left join preloaded_leads p on p.lead_slug = t.lead_slug
      where t.tenant_slug = ${MORNING_OUTREACH_TENANT_SLUG}
        and t.outreach_batch_date = ${batchDate}::date
        and t.recommended_channel = ${channel}
        and t.status = 'new'
      order by t.created_at asc
      limit ${channel === "email" ? MORNING_EMAIL_DAILY_CAP : MORNING_SMS_DAILY_CAP}
    `;
  } catch (err) {
    if (missingTable(err)) return [];
    throw err;
  }
}

async function countBatch(sql: Sql, batchDate: string) {
  try {
    const rows = await sql<{ channel: string; n: number }>`
      select recommended_channel as channel, count(*)::int as n
      from tenant_leads
      where tenant_slug = ${MORNING_OUTREACH_TENANT_SLUG}
        and outreach_batch_date = ${batchDate}::date
        and status = 'new'
        and recommended_channel in ('email', 'sms', 'skip')
      group by 1
    `;
    const map = Object.fromEntries(rows.map((r) => [r.channel, Number(r.n) || 0]));
    return {
      emailReady: map.email ?? 0,
      smsReady: map.sms ?? 0,
      skipped: map.skip ?? 0,
    };
  } catch (err) {
    if (missingTable(err)) return { emailReady: 0, smsReady: 0, skipped: 0 };
    throw err;
  }
}

function simulationMode(): boolean {
  return parseOutreachMode(env("OUTREACH_MODE")) !== "live";
}

export async function readMorningOutreachSnapshot(_request?: Request): Promise<MorningOutreachSnapshot> {
  const sql = await getSql();
  const batchDate = pacificBatchDateIso();
  const counts = await countBatch(sql, batchDate);
  const smsRows = await loadBatchRows(sql, "sms", batchDate);
  const smsCopyBlock = smsRows
    .map((row) => {
      const slug = row.lead_slug ?? "";
      const body = renderMorningOutreachSms({
        businessName: row.business_name,
        leadSlug: slug,
        niche: row.niche,
        city: row.city,
        contactName: row.contact_name,
      });
      return `${row.business_name} (${slug})\n${body}`;
    })
    .join("\n\n---\n\n");
  return {
    batchDate,
    simulation: simulationMode(),
    ...counts,
    smsCopyBlock,
  };
}

export async function refreshMorningOutreachBatch(request: Request) {
  await assertAutopilotDesk(request);
  const sql = await getSql();
  return preloadMorningOutreachBatch(sql);
}

async function markContacted(sql: Sql, id: string) {
  await sql`
    update tenant_leads
    set status = 'contacted', contacted_at = now()
    where id = ${id}::uuid
  `.catch(() => undefined);
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function sendMorningEmailBatch(request: Request): Promise<{
  simulation: boolean;
  sent: number;
  failed: number;
  skipped: number;
}> {
  await assertAutopilotDesk(request);
  const sql = await getSql();
  const batchDate = pacificBatchDateIso();
  const rows = await loadBatchRows(sql, "email", batchDate);
  const simulation = simulationMode();
  let sent = 0;
  let failed = 0;
  let skipped = 0;

  for (const row of rows) {
    const slug = (row.lead_slug ?? "").trim();
    const to = (row.email ?? "").trim();
    if (!slug || !to) {
      skipped += 1;
      continue;
    }
    const { subject, text } = renderMorningOutreachEmail({
      businessName: row.business_name,
      leadSlug: slug,
      niche: row.niche,
      city: row.city,
      contactName: row.contact_name,
    });
    if (simulation) {
      console.info("[morning-outreach] simulation email", { to, subject: subject.slice(0, 80) });
      sent += 1;
      continue;
    }
    const { deliverOutreachMessage } = await import("./notify.server");
    const result = await deliverOutreachMessage({
      channel: "email",
      to,
      subject,
      body: text,
      businessName: row.business_name,
      previewUrl: text.match(/https:\/\/\S+/)?.[0],
    });
    if (result.status === "sent") {
      sent += 1;
      await markContacted(sql, row.id);
      await setLeadOutreachStatus(sql, slug, "sent");
    } else if (result.status === "skipped") {
      skipped += 1;
    } else {
      failed += 1;
    }
    await sleep(SEND_DELAY_MS);
  }

  return { simulation, sent, failed, skipped };
}

export async function sendMorningSmsBatch(request: Request): Promise<{
  simulation: boolean;
  sent: number;
  failed: number;
  skipped: number;
  manualOnly: number;
}> {
  await assertAutopilotDesk(request);
  const sql = await getSql();
  const batchDate = pacificBatchDateIso();
  const rows = await loadBatchRows(sql, "sms", batchDate);
  const simulation = simulationMode();
  let sent = 0;
  let failed = 0;
  let skipped = 0;
  let manualOnly = 0;

  const { hasSmsOptIn } = await import("./sms-opt-in.server");

  for (const row of rows) {
    const slug = (row.lead_slug ?? "").trim();
    const to = (row.phone ?? "").trim();
    if (!slug || !to) {
      skipped += 1;
      continue;
    }
    const body = renderMorningOutreachSms({
      businessName: row.business_name,
      leadSlug: slug,
      niche: row.niche,
      city: row.city,
      contactName: row.contact_name,
    });
    const optedIn = row.sms_opt_in === true || (await hasSmsOptIn(to));
    if (!optedIn) {
      manualOnly += 1;
      continue;
    }
    if (simulation) {
      console.info("[morning-outreach] simulation sms", { to: to.slice(-4) });
      sent += 1;
      continue;
    }
    const { deliverOutreachMessage } = await import("./notify.server");
    const result = await deliverOutreachMessage({
      channel: "sms",
      to,
      subject: "",
      body,
      businessName: row.business_name,
    });
    if (result.status === "sent") {
      sent += 1;
      await markContacted(sql, row.id);
      await setLeadOutreachStatus(sql, slug, "sent");
    } else if (result.status === "skipped") {
      skipped += 1;
    } else {
      failed += 1;
    }
    await sleep(SEND_DELAY_MS);
  }

  return { simulation, sent, failed, skipped, manualOnly };
}