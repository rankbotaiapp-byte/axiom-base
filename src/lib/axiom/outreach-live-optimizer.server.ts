import { getSql } from "@/lib/db";
import { env } from "@/lib/env.server";
import { newId } from "@/lib/utils";
import {
  DEFAULT_RUNTIME_SETTINGS,
  TRICKLE_CAMPAIGN_PREFIX,
  evaluateLiveModeReadiness,
  last10Digits,
  normalizeRuntimeSettings,
  parseInteractionEventType,
  parseSequenceVariant,
  pickTrickleChannel,
  planTrickleSchedule,
  qualifiesForTrickle,
  renderTouch,
  resolveTrickleBatchSize,
  secondsUntil,
  snippet,
  trickleDemoUrl,
  trickleMayCallProviders,
  type InteractionChannel,
  type InteractionEventType,
  type LiveModeReadiness,
  type RuntimeSettings,
  type TrickleCandidate,
  type TrickleQueueStatus,
} from "./outreach-live-optimizer.ts";

type Sql = Awaited<ReturnType<typeof getSql>>;

const SETTINGS_ID = "platform";

function missingRelation(err: unknown): boolean {
  const message = err instanceof Error ? err.message : "";
  return /does not exist|undefined_table|undefined_column/i.test(message);
}

export class OutreachOptimizerError extends Error {
  status: number;
  details?: Record<string, unknown>;
  constructor(status: number, message: string, details?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

// ---------------------------------------------------------------------------
// Runtime settings
// ---------------------------------------------------------------------------

export async function readRuntimeSettings(sql?: Sql): Promise<RuntimeSettings> {
  try {
    const db = sql ?? (await getSql());
    const rows = await db<Record<string, unknown>>`
      select outreach_live_mode, daily_trickle_cap, trickle_interval_minutes,
             active_sequence_variant, live_armed_at
      from platform_runtime_settings where id = ${SETTINGS_ID} limit 1
    `;
    return normalizeRuntimeSettings(rows[0]);
  } catch (err) {
    if (missingRelation(err)) return { ...DEFAULT_RUNTIME_SETTINGS };
    throw err;
  }
}

export function readLiveModeReadiness(): LiveModeReadiness {
  return evaluateLiveModeReadiness(env);
}

/** True only when OUTREACH_MODE=live AND the desk toggle is armed. */
export async function trickleLiveArmed(sql?: Sql): Promise<boolean> {
  const readiness = readLiveModeReadiness();
  if (!readiness.envModeLive) return false;
  const settings = await readRuntimeSettings(sql);
  return trickleMayCallProviders({ envModeLive: readiness.envModeLive, outreachLiveMode: settings.outreachLiveMode });
}

export type ModeSnapshot = {
  settings: RuntimeSettings;
  readiness: LiveModeReadiness;
  label: "LIVE MODE" | "SIMULATION";
};

export async function readModeSnapshot(): Promise<ModeSnapshot> {
  const settings = await readRuntimeSettings();
  const readiness = readLiveModeReadiness();
  const live = trickleMayCallProviders({ envModeLive: readiness.envModeLive, outreachLiveMode: settings.outreachLiveMode });
  return { settings, readiness, label: live ? "LIVE MODE" : "SIMULATION" };
}

export async function setOutreachLiveMode(input: {
  live: boolean;
  dailyTrickleCap?: number;
  trickleIntervalMinutes?: number;
  activeSequenceVariant?: string;
}): Promise<ModeSnapshot> {
  const readiness = readLiveModeReadiness();
  if (input.live && !readiness.ready) {
    throw new OutreachOptimizerError(412, `Live mode needs ${readiness.missing.join(", ")}`, {
      missing: readiness.missing,
    });
  }
  const sql = await getSql();
  const current = await readRuntimeSettings(sql);
  const next = normalizeRuntimeSettings({
    outreach_live_mode: input.live,
    daily_trickle_cap: input.dailyTrickleCap ?? current.dailyTrickleCap,
    trickle_interval_minutes: input.trickleIntervalMinutes ?? current.trickleIntervalMinutes,
    active_sequence_variant: input.activeSequenceVariant ?? current.activeSequenceVariant,
  });
  try {
    await sql`
      insert into platform_runtime_settings (
        id, outreach_live_mode, daily_trickle_cap, trickle_interval_minutes,
        active_sequence_variant, live_armed_at, updated_at
      ) values (
        ${SETTINGS_ID}, ${next.outreachLiveMode}, ${next.dailyTrickleCap}, ${next.trickleIntervalMinutes},
        ${next.activeSequenceVariant}, ${next.outreachLiveMode ? new Date().toISOString() : null}, now()
      )
      on conflict (id) do update set
        outreach_live_mode = excluded.outreach_live_mode,
        daily_trickle_cap = excluded.daily_trickle_cap,
        trickle_interval_minutes = excluded.trickle_interval_minutes,
        active_sequence_variant = excluded.active_sequence_variant,
        live_armed_at = case
          when excluded.outreach_live_mode and not platform_runtime_settings.outreach_live_mode then now()
          when excluded.outreach_live_mode then platform_runtime_settings.live_armed_at
          else null
        end,
        updated_at = now()
    `;
    // Disarming parks trickle follow-ups; re-arming resumes them.
    if (next.outreachLiveMode) {
      await sql`
        update outreach_sequences set status = 'active', stopped_reason = ''
        where status = 'paused' and campaign_id like ${`${TRICKLE_CAMPAIGN_PREFIX}%`}
      `.catch(() => undefined);
    } else {
      await sql`
        update outreach_sequences set status = 'paused', stopped_reason = 'live_mode_off'
        where status = 'active' and campaign_id like ${`${TRICKLE_CAMPAIGN_PREFIX}%`}
      `.catch(() => undefined);
    }
  } catch (err) {
    if (missingRelation(err)) {
      throw new OutreachOptimizerError(503, "Run migration 0121_outreach_live_optimizer first.");
    }
    throw err;
  }
  return readModeSnapshot();
}

// ---------------------------------------------------------------------------
// Trickle batch
// ---------------------------------------------------------------------------

async function trickleTouch1Today(sql: Sql): Promise<number> {
  const rows = await sql<{ n: number }>`
    select count(*)::int as n from outreach_queue
    where campaign_id like ${`${TRICKLE_CAMPAIGN_PREFIX}%`}
      and touch_step = 1
      and (
        (status = 'sent' and sent_at >= (date_trunc('day', now() at time zone 'America/Los_Angeles') at time zone 'America/Los_Angeles'))
        or status in ('pending', 'rate_limited')
      )
  `.catch(() => [] as { n: number }[]);
  return Number(rows[0]?.n ?? 0) || 0;
}

export async function readTrickleStatus(sql?: Sql): Promise<TrickleQueueStatus & { secondsToNext: number | null; touch1Today: number }> {
  const db = sql ?? (await getSql());
  const like = `${TRICKLE_CAMPAIGN_PREFIX}%`;
  // Pacific-day boundary, matching outreach-scheduler.server.ts.
  const rows = await db<{
    pending: number;
    sent_today: number;
    failed_today: number;
    next_at: unknown;
    last_sent_at: unknown;
  }>`
    select
      count(*) filter (where status in ('pending', 'rate_limited'))::int as pending,
      count(*) filter (
        where status = 'sent'
          and sent_at >= (date_trunc('day', now() at time zone 'America/Los_Angeles') at time zone 'America/Los_Angeles')
      )::int as sent_today,
      count(*) filter (
        where status = 'failed'
          and created_at >= (date_trunc('day', now() at time zone 'America/Los_Angeles') at time zone 'America/Los_Angeles')
      )::int as failed_today,
      min(scheduled_for) filter (where status in ('pending', 'rate_limited')) as next_at,
      max(sent_at) filter (where status = 'sent') as last_sent_at
    from outreach_queue
    where campaign_id like ${like}
  `.catch(() => []);
  const row = rows[0];
  const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v ? String(v) : null);
  const nextAt = iso(row?.next_at);
  return {
    pending: Number(row?.pending ?? 0) || 0,
    sentToday: Number(row?.sent_today ?? 0) || 0,
    failedToday: Number(row?.failed_today ?? 0) || 0,
    nextAt,
    lastSentAt: iso(row?.last_sent_at),
    secondsToNext: secondsUntil(nextAt, new Date()),
    touch1Today: await trickleTouch1Today(db),
  };
}

export type TrickleLaunchResult = {
  campaignId: string;
  queued: number;
  followUps: number;
  skipped: number;
  firstAt: string | null;
  lastAt: string | null;
  intervalMinutes: number;
  variant: string;
  status: Awaited<ReturnType<typeof readTrickleStatus>>;
};

type CandidateRow = {
  id: string;
  lead_slug: string;
  business_name: string;
  contact_email: string | null;
  contact_phone: string | null;
  niche: string | null;
  trade_type: string | null;
  city: string | null;
  county: string | null;
};

async function selectTrickleCandidates(sql: Sql, limit: number): Promise<Array<TrickleCandidate & { id: string; county: string; tradeType: string }>> {
  const rows = await sql<CandidateRow>`
    select l.id, l.lead_slug, l.business_name, l.contact_email, l.contact_phone,
           coalesce(l.niche, '') as niche, coalesce(l.trade_type, '') as trade_type,
           coalesce(l.city, '') as city, coalesce(l.county, '') as county
    from preloaded_leads l
    where l.claimed = false
      and coalesce(l.active, true) = true
      and btrim(coalesce(l.lead_slug, '')) <> ''
      and (btrim(coalesce(l.contact_email, '')) <> '' or btrim(coalesce(l.contact_phone, '')) <> '')
      and not exists (select 1 from outreach_queue q where q.lead_slug = l.lead_slug)
      and not exists (
        select 1 from outreach_sequences s where s.lead_slug = l.lead_slug and s.status in ('active', 'paused')
      )
      and not exists (select 1 from outreach_lead_quarantine qq where qq.lead_slug = l.lead_slug)
      and not exists (
        select 1 from outreach_suppressions sp
        where (btrim(sp.email) <> '' and lower(sp.email) = lower(btrim(coalesce(l.contact_email, ''))))
           or (btrim(sp.phone) <> '' and right(regexp_replace(sp.phone, '\\D', '', 'g'), 10)
                = right(regexp_replace(coalesce(l.contact_phone, ''), '\\D', '', 'g'), 10))
      )
    order by coalesce(l.qa_approved, false) desc, coalesce(l.prime_score, 0) desc, l.lead_slug asc
    limit ${limit * 3}
  `;
  return rows
    .map((row) => ({
      id: row.id,
      leadSlug: row.lead_slug,
      businessName: row.business_name ?? "",
      phone: (row.contact_phone ?? "").trim(),
      email: (row.contact_email ?? "").trim(),
      niche: (row.niche || row.trade_type || "plumbing").toLowerCase(),
      city: row.city ?? "",
      county: row.county ?? "",
      tradeType: row.trade_type ?? "",
    }))
    .filter(qualifiesForTrickle)
    .slice(0, limit);
}

export async function launchTrickleBatch(input: { size?: number; origin: string }): Promise<TrickleLaunchResult> {
  const sql = await getSql();
  const readiness = readLiveModeReadiness();
  const settings = await readRuntimeSettings(sql);
  if (!trickleMayCallProviders({ envModeLive: readiness.envModeLive, outreachLiveMode: settings.outreachLiveMode })) {
    throw new OutreachOptimizerError(409, "Arm LIVE MODE before sending a trickle batch.");
  }
  const origin = (env("NEXT_PUBLIC_APP_URL") || input.origin).replace(/\/$/, "");
  const already = await trickleTouch1Today(sql);
  const size = resolveTrickleBatchSize({
    requested: input.size,
    dailyCap: settings.dailyTrickleCap,
    sentOrQueuedToday: already,
  });
  const campaignId = `${TRICKLE_CAMPAIGN_PREFIX}${newId("c").slice(2)}`;
  const variant = parseSequenceVariant(settings.activeSequenceVariant);
  if (size <= 0) {
    return {
      campaignId,
      queued: 0,
      followUps: 0,
      skipped: 0,
      firstAt: null,
      lastAt: null,
      intervalMinutes: settings.trickleIntervalMinutes,
      variant,
      status: await readTrickleStatus(sql),
    };
  }

  let candidates: Awaited<ReturnType<typeof selectTrickleCandidates>>;
  try {
    candidates = await selectTrickleCandidates(sql, size);
  } catch (err) {
    if (missingRelation(err)) throw new OutreachOptimizerError(503, "Run migration 0121_outreach_live_optimizer first.");
    throw err;
  }

  // Touch 1 is armed now: the first row is due immediately, the rest spaced by the interval.
  const plan = planTrickleSchedule(candidates, new Date(), settings.trickleIntervalMinutes);
  let queued = 0;
  let followUps = 0;
  let skipped = 0;
  for (const slot of plan) {
    const lead = slot.item;
    const channel = pickTrickleChannel(lead);
    if (!channel) {
      skipped += 1;
      continue;
    }
    const url = trickleDemoUrl(origin, lead, variant);
    const t1 = renderTouch(variant, 1, channel, lead, url);
    try {
      await sql`
        insert into outreach_queue (
          id, business_name, phone, email, niche, channel, status, scheduled_for,
          lead_slug, campaign_id, subject, body, variant_key, touch_step
        ) values (
          ${newId("oq")}, ${lead.businessName.slice(0, 160)}, ${lead.phone.slice(0, 40)},
          ${lead.email.slice(0, 160)}, ${lead.niche.slice(0, 40)}, ${channel}, ${"pending"},
          ${slot.touch1At}, ${lead.leadSlug.slice(0, 120)}, ${campaignId},
          ${t1.subject.slice(0, 200)}, ${t1.body}, ${variant}, ${1}
        )
      `;
      queued += 1;
      const sequenceId = newId("seq");
      await sql`
        insert into outreach_sequences (id, lead_slug, campaign_id, channel, county, trade_type, strategy, status)
        values (
          ${sequenceId}, ${lead.leadSlug}, ${campaignId}, ${channel}, ${lead.county},
          ${lead.tradeType || lead.niche}, ${`variant:${variant}`}, ${"active"}
        )
      `;
      for (const follow of slot.followUps) {
        const touch = follow.step >= 7 ? 3 : 2;
        const copy = renderTouch(variant, touch, channel, lead, url);
        const body = channel === "email" ? `${copy.subject}\n\n${copy.body}` : copy.body;
        await sql`
          insert into outreach_touches (id, sequence_id, step, label, status, scheduled_at, body)
          values (${newId("tch")}, ${sequenceId}, ${follow.step}, ${`Touch ${touch}`}, ${"scheduled"}, ${follow.at}, ${body})
        `;
        followUps += 1;
      }
    } catch (err) {
      if (missingRelation(err)) throw new OutreachOptimizerError(503, "Run migration 0121_outreach_live_optimizer first.");
      skipped += 1;
      console.error("[trickle] enqueue failed", {
        leadSlug: lead.leadSlug,
        message: err instanceof Error ? err.message.slice(0, 200) : String(err),
      });
    }
  }
  const scheduled = plan.map((slot) => slot.touch1At);
  return {
    campaignId,
    queued,
    followUps,
    skipped,
    firstAt: scheduled[0] ?? null,
    lastAt: scheduled[scheduled.length - 1] ?? null,
    intervalMinutes: settings.trickleIntervalMinutes,
    variant,
    status: await readTrickleStatus(sql),
  };
}

/** Desk poll driver: one guarded queue tick per process at a time. */
export async function tickTrickleQueue(): Promise<void> {
  const host = globalThis as typeof globalThis & { __axiomTrickleTick?: boolean };
  if (host.__axiomTrickleTick) return;
  host.__axiomTrickleTick = true;
  try {
    const sql = await getSql();
    if (!(await trickleLiveArmed(sql))) return;
    const { processOutreachQueue } = await import("./outreach-scheduler.server");
    await processOutreachQueue(sql);
  } catch (err) {
    console.error("[trickle] tick failed", err instanceof Error ? err.message.slice(0, 200) : err);
  } finally {
    host.__axiomTrickleTick = false;
  }
}

// ---------------------------------------------------------------------------
// Interaction events
// ---------------------------------------------------------------------------

export type InteractionInput = {
  leadId: string;
  businessName?: string;
  niche?: string;
  channel?: InteractionChannel;
  variantKey?: string;
  eventType: InteractionEventType;
  payloadSnippet?: string;
  isSimulated?: boolean;
  testRunId?: string;
  /** Skip if the same lead+event was logged within this many minutes. */
  dedupeMinutes?: number;
};

/** Never throws: telemetry must not break a webhook. */
export async function recordInteractionEvent(input: InteractionInput): Promise<boolean> {
  const eventType = parseInteractionEventType(input.eventType);
  const leadId = String(input.leadId ?? "").trim().slice(0, 120);
  if (!eventType || !leadId) return false;
  try {
    const sql = await getSql();
    if (input.dedupeMinutes && input.dedupeMinutes > 0) {
      const recent = await sql<{ id: string }>`
        select id from outreach_interaction_events
        where lead_id = ${leadId} and event_type = ${eventType}
          and created_at > now() - make_interval(mins => ${Math.round(input.dedupeMinutes)})
        limit 1
      `;
      if (recent[0]) return false;
    }
    await sql`
      insert into outreach_interaction_events (
        id, lead_id, business_name, niche, channel, variant_key, event_type,
        payload_snippet, is_simulated, test_run_id
      ) values (
        ${newId("oie")}, ${leadId}, ${String(input.businessName ?? "").slice(0, 160)},
        ${String(input.niche ?? "").slice(0, 40)}, ${input.channel ?? ""},
        ${String(input.variantKey ?? "").slice(0, 40)}, ${eventType},
        ${snippet(input.payloadSnippet ?? "")}, ${input.isSimulated === true},
        ${String(input.testRunId ?? "").slice(0, 80)}
      )
    `;
    return true;
  } catch (err) {
    if (!missingRelation(err)) {
      console.error("[interaction-events] insert failed", err instanceof Error ? err.message.slice(0, 200) : err);
    }
    return false;
  }
}

type LeadContext = { leadId: string; businessName: string; niche: string; variantKey: string };

/** Look up the most recent outreach row for a phone/email. Prospects only — shop customers return null. */
async function leadContextByDestination(channel: "sms" | "email", destination: string): Promise<LeadContext | null> {
  const dest = destination.trim();
  if (!dest) return null;
  try {
    const sql = await getSql();
    const rows =
      channel === "sms"
        ? await (async () => {
            const tail = last10Digits(dest);
            if (!tail) return [];
            return sql<{ lead_slug: string; business_name: string; niche: string; variant_key: string }>`
              select lead_slug, business_name, niche, coalesce(variant_key, '') as variant_key
              from outreach_queue
              where btrim(lead_slug) <> ''
                and right(regexp_replace(phone, '\\D', '', 'g'), 10) = ${tail}
              order by created_at desc limit 1
            `;
          })()
        : await sql<{ lead_slug: string; business_name: string; niche: string; variant_key: string }>`
            select lead_slug, business_name, niche, coalesce(variant_key, '') as variant_key
            from outreach_queue
            where btrim(lead_slug) <> '' and lower(email) = lower(${dest})
            order by created_at desc limit 1
          `;
    const row = rows[0];
    if (!row) return null;
    return { leadId: row.lead_slug, businessName: row.business_name, niche: row.niche, variantKey: row.variant_key };
  } catch {
    return null;
  }
}

async function leadContextBySlug(leadId: string): Promise<LeadContext> {
  const fallback: LeadContext = { leadId, businessName: "", niche: "", variantKey: "" };
  try {
    const sql = await getSql();
    const rows = await sql<{ business_name: string; niche: string; variant_key: string }>`
      select business_name, niche, coalesce(variant_key, '') as variant_key
      from outreach_queue where lead_slug = ${leadId}
      order by created_at desc limit 1
    `;
    if (rows[0]) return { leadId, businessName: rows[0].business_name, niche: rows[0].niche, variantKey: rows[0].variant_key };
    const leads = await sql<{ business_name: string; niche: string }>`
      select business_name, coalesce(nullif(niche, ''), trade_type, '') as niche
      from preloaded_leads where lead_slug = ${leadId} or id = ${leadId} limit 1
    `;
    if (leads[0]) return { ...fallback, businessName: leads[0].business_name, niche: leads[0].niche };
  } catch {
    /* fall through */
  }
  return fallback;
}

export async function recordInteractionByDestination(input: {
  channel: "sms" | "email";
  destination: string;
  eventType: InteractionEventType;
  payloadSnippet?: string;
  dedupeMinutes?: number;
}): Promise<boolean> {
  const ctx = await leadContextByDestination(input.channel, input.destination);
  if (!ctx) return false;
  return recordInteractionEvent({
    ...ctx,
    channel: input.channel,
    eventType: input.eventType,
    payloadSnippet: input.payloadSnippet,
    dedupeMinutes: input.dedupeMinutes,
  });
}

export async function recordInteractionForLead(input: {
  leadId: string;
  eventType: InteractionEventType;
  channel?: InteractionChannel;
  businessName?: string;
  niche?: string;
  variantKey?: string;
  payloadSnippet?: string;
  dedupeMinutes?: number;
  isSimulated?: boolean;
}): Promise<boolean> {
  const leadId = String(input.leadId ?? "").trim();
  if (!leadId) return false;
  const ctx = await leadContextBySlug(leadId);
  return recordInteractionEvent({
    leadId,
    businessName: input.businessName || ctx.businessName,
    niche: input.niche || ctx.niche,
    variantKey: input.variantKey || ctx.variantKey,
    channel: input.channel,
    eventType: input.eventType,
    payloadSnippet: input.payloadSnippet,
    dedupeMinutes: input.dedupeMinutes,
    isSimulated: input.isSimulated,
  });
}

export type InteractionEventRow = {
  id: string;
  leadId: string;
  businessName: string;
  niche: string;
  channel: string;
  variantKey: string;
  eventType: InteractionEventType;
  payloadSnippet: string;
  createdAt: string;
};

export async function listInteractionEvents(input: { since?: string; limit?: number; includeSimulated?: boolean }): Promise<{
  events: InteractionEventRow[];
  counts: Partial<Record<InteractionEventType, number>>;
}> {
  const limit = Math.min(200, Math.max(1, Math.round(input.limit ?? 50)));
  const since = input.since && Number.isFinite(Date.parse(input.since)) ? new Date(input.since).toISOString() : null;
  const includeSim = input.includeSimulated === true;
  try {
    const sql = await getSql();
    const rows = await sql<{
      id: string;
      lead_id: string;
      business_name: string;
      niche: string;
      channel: string;
      variant_key: string;
      event_type: string;
      payload_snippet: string;
      created_at: unknown;
    }>`
      select id, lead_id, business_name, niche, channel, variant_key, event_type, payload_snippet, created_at
      from outreach_interaction_events
      where (${includeSim} or coalesce(is_simulated, false) = false)
        and (${since}::timestamptz is null or created_at > ${since}::timestamptz)
      order by created_at desc
      limit ${limit}
    `;
    const countRows = await sql<{ event_type: string; n: number }>`
      select event_type, count(*)::int as n
      from outreach_interaction_events
      where (${includeSim} or coalesce(is_simulated, false) = false)
        and created_at >= (date_trunc('day', now() at time zone 'America/Los_Angeles') at time zone 'America/Los_Angeles')
      group by event_type
    `;
    const counts: Partial<Record<InteractionEventType, number>> = {};
    for (const row of countRows) {
      const t = parseInteractionEventType(row.event_type);
      if (t) counts[t] = Number(row.n) || 0;
    }
    return {
      events: rows.flatMap((row) => {
        const t = parseInteractionEventType(row.event_type);
        if (!t) return [];
        return [
          {
            id: row.id,
            leadId: row.lead_id,
            businessName: row.business_name,
            niche: row.niche,
            channel: row.channel,
            variantKey: row.variant_key,
            eventType: t,
            payloadSnippet: row.payload_snippet,
            createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
          },
        ];
      }),
      counts,
    };
  } catch (err) {
    if (missingRelation(err)) return { events: [], counts: {} };
    throw err;
  }
}
