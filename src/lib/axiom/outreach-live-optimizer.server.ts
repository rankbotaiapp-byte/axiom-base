import { getSql, withTransaction } from "@/lib/db";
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
  TRICKLE_BATCH_MAX,
  TRICKLE_BATCH_MIN,
  TRICKLE_TICKET_TTL_MS,
  signTrickleTicket,
  ticketFailureMessage,
  trickleMayFire,
  trickleWindowStatus,
  verifyTrickleTicket,
  type TrickleWindowStatus,
  qualifiesForTrickle,
  renderTouch,
  resolveTrickleBatchSize,
  secondsUntil,
  snippet,
  trickleDemoUrl,
  trickleMayCallProviders,
  trickleRunProgress,
  withTrickleTracking,
  type InteractionChannel,
  type InteractionEventType,
  type LiveModeReadiness,
  type RuntimeSettings,
  type TrickleCandidate,
  type TrickleQueueStatus,
} from "./outreach-live-optimizer.ts";
import { isReserved555Number } from "./demand-radar";
import { tenantPreviewUrl } from "./preview-link";
import {
  outreachEmailOrigin,
  plumbingTrickleTouch1Subject,
  trickleSubjectAbGroup,
  trickleSubjectVariantKey,
} from "./outreach-proof-first.ts";
import { effectiveDailyCap, WARMUP_DAILY_CAP } from "./daily-cockpit";
import { setLeadOutreachStatus } from "./outreach-suppression.server";

const NO_APPROVED_LEADS = "No approved leads waiting. Approve leads in Step 3 of the Daily Cockpit first.";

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
    let settings: RuntimeSettings;
    try {
      const rows = await db<Record<string, unknown>>`
        select outreach_live_mode, daily_trickle_cap, trickle_interval_minutes,
               active_sequence_variant, live_armed_at, trickle_fired_at
        from platform_runtime_settings where id = ${SETTINGS_ID} limit 1
      `;
      settings = normalizeRuntimeSettings(rows[0]);
    } catch (err) {
      // Pre-0122: no trickle_fired_at yet, so Step 3 can never be confirmed (fail closed).
      if (!/trickle_fired_at/i.test(err instanceof Error ? err.message : "")) throw err;
      const rows = await db<Record<string, unknown>>`
        select outreach_live_mode, daily_trickle_cap, trickle_interval_minutes,
               active_sequence_variant, live_armed_at
        from platform_runtime_settings where id = ${SETTINGS_ID} limit 1
      `;
      settings = normalizeRuntimeSettings(rows[0]);
    }
    return { ...settings, plumbingOnly: await readPlumbingOnly(db) };
  } catch (err) {
    if (missingRelation(err)) return { ...DEFAULT_RUNTIME_SETTINGS };
    throw err;
  }
}

/** Pre-0138 (no column) keeps the plumbing-only default. Never call inside a transaction. */
async function readPlumbingOnly(sql: Sql): Promise<boolean> {
  try {
    const rows = await sql<{ plumbing_only: boolean | null }>`
      select plumbing_only from platform_runtime_settings where id = ${SETTINGS_ID} limit 1
    `;
    return rows[0]?.plumbing_only !== false;
  } catch {
    return DEFAULT_RUNTIME_SETTINGS.plumbingOnly;
  }
}

const MIGRATION_0122_MESSAGE = "Run migration 0122_trickle_fire_confirm first.";

/** True once migration 0122 added `trickle_fired_at`; without it Step 3 can never be confirmed. */
async function fireStampColumnReady(sql: Sql): Promise<boolean> {
  try {
    await sql`select trickle_fired_at from platform_runtime_settings limit 0`;
    return true;
  } catch (err) {
    if (missingRelation(err)) return false;
    throw err;
  }
}

/**
 * Read the settings row and hold `FOR UPDATE` until the transaction ends, so arm/disarm
 * and LIVE TO FIRE serialize on it. Columns are chosen up front (`stampReady` comes from
 * `fireStampColumnReady` outside the transaction): a failed statement would abort the tx.
 */
async function lockRuntimeSettings(tx: Sql, stampReady: boolean): Promise<RuntimeSettings | null> {
  const rows = await tx.query<Record<string, unknown>>(
    `select outreach_live_mode, daily_trickle_cap, trickle_interval_minutes,
            active_sequence_variant, live_armed_at${stampReady ? ", trickle_fired_at" : ""}
     from platform_runtime_settings where id = $1 for update`,
    [SETTINGS_ID],
  );
  return rows[0] ? normalizeRuntimeSettings(rows[0]) : null;
}

export function readLiveModeReadiness(): LiveModeReadiness {
  return evaluateLiveModeReadiness(env);
}

/**
 * True only when OUTREACH_MODE=live, the desk toggle is armed (Step 1), AND
 * "LIVE TO FIRE" was confirmed after a signed preflight during this arm (Step 3).
 * The queue processor releases trickle rows only while this holds.
 */
export async function trickleLiveArmed(sql?: Sql): Promise<boolean> {
  const readiness = readLiveModeReadiness();
  if (!readiness.envModeLive) return false;
  const settings = await readRuntimeSettings(sql);
  return trickleMayFire({ envModeLive: readiness.envModeLive, ...settings });
}

export type ModeSnapshot = {
  settings: RuntimeSettings;
  readiness: LiveModeReadiness;
  label: "LIVE MODE" | "SIMULATION";
  /** Step 3 confirmed: the paced trickle is releasing sends. */
  firing: boolean;
  window: TrickleWindowStatus;
  /** The cap the trickle actually enforces: the runtime cap, never above the warm-up ceiling. */
  effectiveDailyCap: number;
  dailyCapCeiling: number;
};

export async function readModeSnapshot(): Promise<ModeSnapshot> {
  const settings = await readRuntimeSettings();
  const readiness = readLiveModeReadiness();
  const live = trickleMayCallProviders({ envModeLive: readiness.envModeLive, outreachLiveMode: settings.outreachLiveMode });
  return {
    settings,
    readiness,
    label: live ? "LIVE MODE" : "SIMULATION",
    firing: trickleMayFire({ envModeLive: readiness.envModeLive, ...settings }),
    window: trickleWindowStatus(new Date()),
    effectiveDailyCap: effectiveDailyCap(settings.dailyTrickleCap),
    dailyCapCeiling: WARMUP_DAILY_CAP,
  };
}

/**
 * /master trickle settings that do not touch the live arm: daily cap (0 to the warm-up
 * ceiling) and the plumbing-only filter. A changed cap invalidates any loaded preflight.
 */
export async function updateTrickleSettings(input: { dailyTrickleCap?: number; plumbingOnly?: boolean }): Promise<ModeSnapshot> {
  const sql = await getSql();
  try {
    if (input.dailyTrickleCap !== undefined) {
      await sql`
        update platform_runtime_settings
        set daily_trickle_cap = ${effectiveDailyCap(input.dailyTrickleCap)}, updated_at = now()
        where id = ${SETTINGS_ID}
      `;
    }
    if (input.plumbingOnly !== undefined) {
      await sql`
        update platform_runtime_settings set plumbing_only = ${input.plumbingOnly}, updated_at = now()
        where id = ${SETTINGS_ID}
      `;
    }
  } catch (err) {
    if (missingRelation(err)) throw new OutreachOptimizerError(503, "Run migration 0138_plumber_enrichment first.");
    throw err;
  }
  return readModeSnapshot();
}

/** HMAC key for preflight tickets. RESEND_API_KEY is always present once Step 1 passes. */
function ticketSecret(): string {
  return env("CRON_SECRET") || env("OUTREACH_CRON_SECRET") || env("RESEND_API_KEY") || "";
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
  const stampReady = await fireStampColumnReady(sql).catch(() => false);
  try {
    // One transaction behind the settings-row lock: a disarm that lands while LIVE TO FIRE
    // is enqueueing waits for that batch to commit (then pauses it below) or roll back.
    // It can never interleave and leave unstamped or still-active trickle rows behind.
    await withTransaction(async (tx) => {
      const current = (await lockRuntimeSettings(tx, stampReady)) ?? { ...DEFAULT_RUNTIME_SETTINGS };
      await writeModeSettings(tx, input, current, stampReady);
    });
  } catch (err) {
    if (missingRelation(err)) {
      throw new OutreachOptimizerError(503, "Run migration 0121_outreach_live_optimizer first.");
    }
    throw err;
  }
  return readModeSnapshot();
}

async function writeModeSettings(
  sql: Sql,
  input: { live: boolean; dailyTrickleCap?: number; trickleIntervalMinutes?: number; activeSequenceVariant?: string },
  current: RuntimeSettings,
  stampReady: boolean,
): Promise<void> {
  const next = normalizeRuntimeSettings({
    outreach_live_mode: input.live,
    daily_trickle_cap: input.dailyTrickleCap ?? current.dailyTrickleCap,
    trickle_interval_minutes: input.trickleIntervalMinutes ?? current.trickleIntervalMinutes,
    active_sequence_variant: input.activeSequenceVariant ?? current.activeSequenceVariant,
  });
  {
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
    // Disarming parks trickle follow-ups and drops the Step 3 fire stamp. Arming alone
    // never resumes anything: only LIVE TO FIRE (fireTrickleBatch) does. No `.catch` here:
    // inside the transaction a swallowed error would abort it, so failures roll back whole.
    if (stampReady && (!next.outreachLiveMode || !current.outreachLiveMode)) {
      await sql`
        update platform_runtime_settings set trickle_fired_at = null where id = ${SETTINGS_ID}
      `;
    }
    if (!next.outreachLiveMode) {
      await sql`
        update outreach_sequences set status = 'paused', stopped_reason = 'live_mode_off'
        where status = 'active' and campaign_id like ${`${TRICKLE_CAMPAIGN_PREFIX}%`}
      `;
    }
  }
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
  const pending = Number(row?.pending ?? 0) || 0;
  // Run progress is derived from the fire stamp so a desk reload mid-drip keeps the bar.
  const firedAt = (await readRuntimeSettings(db).catch(() => DEFAULT_RUNTIME_SETTINGS)).trickleFiredAt;
  let releasedSinceFire = 0;
  if (firedAt) {
    const released = await db<{ n: number }>`
      select count(*)::int as n from outreach_queue
      where campaign_id like ${like}
        and status in ('sent', 'failed')
        and (sent_at >= ${firedAt}::timestamptz or created_at >= ${firedAt}::timestamptz)
    `.catch(() => [] as { n: number }[]);
    releasedSinceFire = Number(released[0]?.n ?? 0) || 0;
  }
  return {
    pending,
    sentToday: Number(row?.sent_today ?? 0) || 0,
    failedToday: Number(row?.failed_today ?? 0) || 0,
    nextAt,
    lastSentAt: iso(row?.last_sent_at),
    run: trickleRunProgress({ firedAt, pending, releasedSinceFire }),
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

type SelectedCandidate = TrickleCandidate & { id: string; county: string; tradeType: string };

type CandidateScan = {
  candidates: SelectedCandidate[];
  scanned: number;
  /** Rows dropped by `qualifiesForTrickle`: any 555 number. */
  excluded555: number;
  /** Rows with no usable real phone or email. */
  excludedNoChannel: number;
};

/**
 * Only leads Eric approved in the Daily Cockpit (Step 3) and not yet emailed, oldest
 * approval first. Nothing else in preloaded_leads is ever picked by the trickle.
 */
async function selectTrickleCandidates(sql: Sql, limit: number, plumbingOnly: boolean): Promise<CandidateScan> {
  const rows = await sql<CandidateRow>`
    select l.id, l.lead_slug, l.business_name, l.contact_email, l.contact_phone,
           coalesce(l.niche, '') as niche, coalesce(l.trade_type, '') as trade_type,
           coalesce(l.city, '') as city, coalesce(l.county, '') as county
    from preloaded_leads l
    join cockpit_leads c on c.lead_slug = l.lead_slug and c.approved = true and c.emailed_at is null
    where l.claimed = false
      and coalesce(l.active, true) = true
      and btrim(coalesce(l.lead_slug, '')) <> ''
      and (${plumbingOnly} = false or lower(coalesce(l.niche, '') || ' ' || coalesce(l.trade_type, '')) like '%plumb%')
      and coalesce(l.outreach_status, '') not in ('replied', 'suppressed')
      and not exists (
        select 1 from outreach_interaction_events ie
        where ie.lead_id = l.lead_slug and ie.is_simulated = false
          and ie.event_type in ('replied', 'bounced', 'unsubscribed')
      )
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
    order by c.approved_at asc nulls last, l.lead_slug asc
    limit ${limit * 3}
  `;
  const mapped: SelectedCandidate[] = rows.map((row) => ({
    id: row.id,
    leadSlug: row.lead_slug,
    businessName: row.business_name ?? "",
    phone: (row.contact_phone ?? "").trim(),
    email: (row.contact_email ?? "").trim(),
    niche: (row.niche || row.trade_type || "plumbing").toLowerCase(),
    city: row.city ?? "",
    county: row.county ?? "",
    tradeType: row.trade_type ?? "",
  }));
  let excluded555 = 0;
  let excludedNoChannel = 0;
  const qualified: SelectedCandidate[] = [];
  for (const lead of mapped) {
    if (qualifiesForTrickle(lead)) qualified.push(lead);
    else if (lead.phone && isReserved555Number(lead.phone)) excluded555 += 1;
    else excludedNoChannel += 1;
  }
  return { candidates: qualified.slice(0, limit), scanned: mapped.length, excluded555, excludedNoChannel };
}

/** Unclaimed leads held back by STOP/opt-out suppression or quarantine (filtered in SQL above). */
async function countBlockedLeads(sql: Sql): Promise<{ optedOut: number; quarantined: number }> {
  const rows = await sql<{ opted_out: number; quarantined: number }>`
    select
      count(*) filter (where exists (
        select 1 from outreach_suppressions sp
        where (btrim(sp.email) <> '' and lower(sp.email) = lower(btrim(coalesce(l.contact_email, ''))))
           or (btrim(sp.phone) <> '' and right(regexp_replace(sp.phone, '\\D', '', 'g'), 10)
                = right(regexp_replace(coalesce(l.contact_phone, ''), '\\D', '', 'g'), 10))
      ))::int as opted_out,
      count(*) filter (where exists (
        select 1 from outreach_lead_quarantine qq where qq.lead_slug = l.lead_slug
      ))::int as quarantined
    from preloaded_leads l
    where l.claimed = false and coalesce(l.active, true) = true
  `.catch(() => [] as { opted_out: number; quarantined: number }[]);
  return { optedOut: Number(rows[0]?.opted_out ?? 0) || 0, quarantined: Number(rows[0]?.quarantined ?? 0) || 0 };
}

// ---------------------------------------------------------------------------
// Step 2: preflight (no writes) → signed ticket
// ---------------------------------------------------------------------------

export type TricklePreflight = {
  ready: boolean;
  /** Why the trickle is not loadable (empty when ready). */
  blockers: string[];
  batchSize: number;
  requested: number;
  intervalMinutes: number;
  dailyCap: number;
  capLeft: number;
  /** Already-queued trickle rows that LIVE TO FIRE would also release. */
  alreadyQueued: number;
  /** Minutes from first to last Touch 1 in this batch. */
  spanMinutes: number;
  window: TrickleWindowStatus;
  excluded: { reserved555: number; noChannel: number; optedOut: number; quarantined: number };
  ticket: string | null;
  ticketExpiresAt: string | null;
  /** Ticket lifetime, so the desk can anchor its countdown to its own clock. */
  ticketTtlMs: number;
};

export async function preflightTrickleBatch(input: { size?: number }): Promise<TricklePreflight> {
  const sql = await getSql();
  const readiness = readLiveModeReadiness();
  const settings = await readRuntimeSettings(sql);
  if (!trickleMayCallProviders({ envModeLive: readiness.envModeLive, outreachLiveMode: settings.outreachLiveMode })) {
    throw new OutreachOptimizerError(409, "Step 1 first: flip to LIVE MODE before loading the trickle.", {
      missing: readiness.missing,
    });
  }
  const now = new Date();
  const window = trickleWindowStatus(now);
  const already = await trickleTouch1Today(sql);
  const status = await readTrickleStatus(sql);
  // Warm-up ceiling: never more than 20 first-touch emails a day, whatever the runtime cap says.
  const cap = effectiveDailyCap(settings.dailyTrickleCap);
  const capLeft = Math.max(0, cap - already);
  const requested = Math.min(TRICKLE_BATCH_MAX, Math.max(TRICKLE_BATCH_MIN, Math.round(input.size ?? TRICKLE_BATCH_MAX)));
  const size = resolveTrickleBatchSize({
    requested,
    dailyCap: cap,
    sentOrQueuedToday: already,
  });

  let scan: CandidateScan = { candidates: [], scanned: 0, excluded555: 0, excludedNoChannel: 0 };
  if (size > 0) {
    try {
      scan = await selectTrickleCandidates(sql, size, settings.plumbingOnly);
    } catch (err) {
      if (missingRelation(err)) throw new OutreachOptimizerError(503, "Run migration 0121_outreach_live_optimizer first.");
      throw err;
    }
  }
  const blocked = await countBlockedLeads(sql);
  const batchSize = scan.candidates.length;
  const blockers: string[] = [];
  if (capLeft <= 0) blockers.push(`Daily warm-up cap reached (${cap}/day). More go out tomorrow.`);
  else if (batchSize === 0) {
    blockers.push(settings.plumbingOnly ? `${NO_APPROVED_LEADS} (Plumbing-only filter is on.)` : NO_APPROVED_LEADS);
  }
  if (!ticketSecret()) blockers.push("No signing key available for the preflight ticket.");
  if (settings.liveArmedAt == null) blockers.push("Live arm timestamp missing — flip to Simulation and back to Live.");
  if (!(await fireStampColumnReady(sql))) blockers.push(MIGRATION_0122_MESSAGE);

  const ready = blockers.length === 0 && batchSize > 0;
  const exp = now.getTime() + TRICKLE_TICKET_TTL_MS;
  const ticket = ready
    ? signTrickleTicket(
        {
          v: 1,
          exp,
          size: batchSize,
          intervalMinutes: settings.trickleIntervalMinutes,
          dailyCap: settings.dailyTrickleCap,
          armedAt: settings.liveArmedAt!,
        },
        ticketSecret(),
      )
    : null;
  return {
    ready,
    blockers,
    batchSize,
    requested,
    intervalMinutes: settings.trickleIntervalMinutes,
    dailyCap: cap,
    capLeft,
    alreadyQueued: status.pending,
    spanMinutes: Math.max(0, batchSize - 1) * settings.trickleIntervalMinutes,
    window,
    excluded: {
      reserved555: scan.excluded555,
      noChannel: scan.excludedNoChannel,
      optedOut: blocked.optedOut,
      quarantined: blocked.quarantined,
    },
    ticket,
    ticketExpiresAt: ticket ? new Date(exp).toISOString() : null,
    ticketTtlMs: ticket ? TRICKLE_TICKET_TTL_MS : 0,
  };
}

// ---------------------------------------------------------------------------
// Step 3: LIVE TO FIRE (verified ticket → enqueue → stamp trickle_fired_at)
// ---------------------------------------------------------------------------

export async function fireTrickleBatch(input: { ticket: unknown; origin: string }): Promise<TrickleLaunchResult> {
  const sql = await getSql();
  const readiness = readLiveModeReadiness();
  const settings = await readRuntimeSettings(sql);
  if (!trickleMayCallProviders({ envModeLive: readiness.envModeLive, outreachLiveMode: settings.outreachLiveMode })) {
    throw new OutreachOptimizerError(409, "Step 1 first: flip to LIVE MODE before firing.");
  }
  const check = verifyTrickleTicket(input.ticket, ticketSecret(), {
    now: new Date(),
    armedAt: settings.liveArmedAt,
    intervalMinutes: settings.trickleIntervalMinutes,
    dailyCap: settings.dailyTrickleCap,
  });
  if (!check.ok) {
    throw new OutreachOptimizerError(428, ticketFailureMessage(check.reason), { reason: check.reason });
  }
  // Check before enqueueing: a batch queued without a fire stamp would leave active
  // sequences whose Touch 2/3 the nurture drain sends even though Touch 1 never did.
  if (!(await fireStampColumnReady(sql))) throw new OutreachOptimizerError(503, MIGRATION_0122_MESSAGE);

  const like = `${TRICKLE_CAMPAIGN_PREFIX}%`;
  let result: Omit<TrickleLaunchResult, "status">;
  try {
    // Enqueue → stamp → resume commit together or not at all. The row lock makes a
    // concurrent disarm wait for this batch (then park it) instead of racing it; a disarm
    // or re-arm that won the lock first fails this fire closed with nothing written.
    result = await withTransaction(async (tx) => {
      const locked = await lockRuntimeSettings(tx, true);
      if (!locked || !locked.outreachLiveMode) {
        throw new OutreachOptimizerError(409, "Live mode was turned off before the fire landed. Nothing was queued.");
      }
      if (locked.liveArmedAt !== settings.liveArmedAt) {
        throw new OutreachOptimizerError(428, ticketFailureMessage("rearmed"), { reason: "rearmed" });
      }
      // Leftover rows from an earlier run only release on this explicit fire, and never
      // for a lead that was claimed or deactivated while they sat parked.
      await tx`
        update outreach_queue q
        set status = 'failed', detail = 'Stale: lead claimed or inactive before re-fire'
        where q.campaign_id like ${like}
          and q.status in ('pending', 'rate_limited')
          and exists (
            select 1 from preloaded_leads l
            where l.lead_slug = q.lead_slug and (l.claimed = true or coalesce(l.active, true) = false)
          )
      `;
      const enqueued = await enqueueTrickleBatch(tx, locked, {
        size: check.ticket.size,
        origin: input.origin,
        plumbingOnly: settings.plumbingOnly,
      });
      const waiting = await tx<{ n: number }>`
        select count(*)::int as n from outreach_queue
        where campaign_id like ${like} and status in ('pending', 'rate_limited')
      `;
      if (enqueued.queued === 0 && (Number(waiting[0]?.n ?? 0) || 0) === 0) {
        throw new OutreachOptimizerError(409, "Nothing to fire — leads or cap changed since preflight. Run Load Trickle again.");
      }
      const stamped = await tx<{ id: string }>`
        update platform_runtime_settings set trickle_fired_at = now(), updated_at = now()
        where id = ${SETTINGS_ID} and outreach_live_mode = true
        returning id
      `;
      if (!stamped[0]) {
        throw new OutreachOptimizerError(409, "Live mode was turned off before the fire landed. Nothing was queued.");
      }
      // Follow-ups parked by an earlier pause resume only on an explicit, stamped fire.
      await tx`
        update outreach_sequences set status = 'active', stopped_reason = ''
        where status = 'paused' and stopped_reason = 'live_mode_off'
          and campaign_id like ${like}
      `;
      return enqueued;
    });
  } catch (err) {
    if (err instanceof OutreachOptimizerError) throw err;
    if (missingRelation(err)) throw new OutreachOptimizerError(503, MIGRATION_0122_MESSAGE);
    throw err;
  }
  // After commit, outside the transaction: a failed status write must not undo the batch.
  await sql`
    update preloaded_leads l set outreach_status = 'queued'
    where coalesce(l.outreach_status, '') in ('', 'ready_to_fire', 'held')
      and exists (select 1 from outreach_queue q where q.lead_slug = l.lead_slug and q.campaign_id = ${result.campaignId})
  `.catch((err: unknown) => {
    console.warn("[trickle] queued status not written", err instanceof Error ? err.message.slice(0, 160) : err);
  });
  return { ...result, status: await readTrickleStatus(sql) };
}

/**
 * Runs inside the fire transaction: every statement uses `sql` (never `getSql()`, which
 * would deadlock PGLite), and each lead sits behind a savepoint so one bad row is skipped
 * without aborting the batch.
 */
async function enqueueTrickleBatch(
  sql: Sql,
  settings: RuntimeSettings,
  input: { size?: number; origin: string; plumbingOnly: boolean },
): Promise<Omit<TrickleLaunchResult, "status">> {
  const origin = (env("NEXT_PUBLIC_APP_URL") || input.origin).replace(/\/$/, "");
  const already = await trickleTouch1Today(sql);
  // Never exceed what the preflight approved, even if it was below the 25 floor.
  const size = Math.min(
    resolveTrickleBatchSize({
      requested: input.size,
      dailyCap: effectiveDailyCap(settings.dailyTrickleCap),
      sentOrQueuedToday: already,
    }),
    Math.max(0, Math.floor(input.size ?? TRICKLE_BATCH_MAX)),
  );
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
    };
  }

  let candidates: SelectedCandidate[];
  try {
    candidates = (await selectTrickleCandidates(sql, size, input.plumbingOnly)).candidates;
  } catch (err) {
    if (missingRelation(err)) throw new OutreachOptimizerError(503, "Run migration 0121_outreach_live_optimizer first.");
    throw err;
  }

  // Touch 1 is armed now: the first row is due immediately, the rest spaced by the interval.
  const plan = planTrickleSchedule(candidates, new Date(), settings.trickleIntervalMinutes);
  let queued = 0;
  let followUps = 0;
  let skipped = 0;
  for (let batchIndex = 0; batchIndex < plan.length; batchIndex += 1) {
    const slot = plan[batchIndex]!;
    const lead = slot.item;
    const subjectAb = trickleSubjectAbGroup(batchIndex);
    const subjectVariantKey = trickleSubjectVariantKey(subjectAb);
    const channel = pickTrickleChannel(lead);
    if (!channel) {
      skipped += 1;
      continue;
    }
    const { cockpitEmailForSend } = await import("./daily-cockpit.server");
    const { renderEmergencyPlumbingEmail } = await import("./emergency-plumbing-outreach");
    const { finalizeOutreachBody } = await import("./legal-notices");
    const { isPlumbingCampaign } = await import("./plumber-outreach");
    const plumbing = isPlumbingCampaign(lead.niche || lead.tradeType);
    // Same personalized preview the nurture drip uses (unclaimed slugs 404 on bare /t/);
    // /t/[slug] is the fallback when no preview route fits the trade/county.
    const preview = tenantPreviewUrl(outreachEmailOrigin(origin), {
      businessName: lead.businessName,
      tradeType: lead.tradeType || lead.niche,
      county: lead.county,
      leadSlug: lead.leadSlug,
      leadId: lead.id,
      city: lead.city,
      phone: lead.phone,
    });
    const trackVariant = plumbing ? subjectVariantKey : variant;
    const url = preview
      ? withTrickleTracking(preview, trackVariant)
      : trickleDemoUrl(origin, lead, trackVariant);
    let t1: { subject: string; body: string } | null = null;
    if (channel === "email" && plumbing) {
      const mail = renderEmergencyPlumbingEmail(1, {
        businessName: lead.businessName,
        city: lead.city,
        previewUrl: url,
        leadId: lead.id || lead.leadSlug,
      });
      const previewOrigin = outreachEmailOrigin(origin);
      t1 = {
        subject: plumbingTrickleTouch1Subject(
          {
            businessName: lead.businessName,
            city: lead.city,
            niche: lead.niche || lead.tradeType || "plumbing",
            leadSlug: lead.leadSlug,
            origin: previewOrigin,
            previewUrl: url,
            rating: null,
            reviewCount: null,
          },
          subjectAb,
        ),
        body: finalizeOutreachBody(mail.text, "email"),
      };
    } else if (channel === "email") {
      const approved = await cockpitEmailForSend(sql, lead.leadSlug);
      if (approved) t1 = { subject: approved.subject, body: approved.text };
    }
    if (!t1) {
      skipped += 1;
      continue;
    }
    let leadFollowUps = 0;
    await sql`savepoint trickle_lead`;
    try {
      await sql`
        insert into outreach_queue (
          id, business_name, phone, email, niche, channel, status, scheduled_for,
          lead_slug, campaign_id, subject, body, variant_key, touch_step
        ) values (
          ${newId("oq")}, ${lead.businessName.slice(0, 160)}, ${lead.phone.slice(0, 40)},
          ${lead.email.slice(0, 160)}, ${lead.niche.slice(0, 40)}, ${channel}, ${"pending"},
          ${slot.touch1At}, ${lead.leadSlug.slice(0, 120)}, ${campaignId},
          ${t1.subject.slice(0, 200)}, ${t1.body}, ${channel === "email" && plumbing ? subjectVariantKey : variant}, ${1}
        )
      `;
      const sequenceId = newId("seq");
      const sequenceVariant = channel === "email" && plumbing ? subjectVariantKey : variant;
      await sql`
        insert into outreach_sequences (id, lead_slug, campaign_id, channel, county, trade_type, strategy, status)
        values (
          ${sequenceId}, ${lead.leadSlug}, ${campaignId}, ${channel}, ${lead.county},
          ${lead.tradeType || lead.niche}, ${`variant:${sequenceVariant}`}, ${"active"}
        )
      `;
      for (const follow of slot.followUps) {
        const touch = follow.step >= 7 ? 3 : 2;
        const copy = renderTouch(variant, touch, channel, {
          businessName: lead.businessName,
          leadId: lead.id || lead.leadSlug,
          niche: lead.niche || lead.tradeType,
        }, url);
        const body = channel === "email" ? `${copy.subject}\n\n${copy.body}` : copy.body;
        await sql`
          insert into outreach_touches (id, sequence_id, step, label, status, scheduled_at, body)
          values (${newId("tch")}, ${sequenceId}, ${follow.step}, ${`Touch ${touch}`}, ${"scheduled"}, ${follow.at}, ${body})
        `;
        leadFollowUps += 1;
      }
      await sql`release savepoint trickle_lead`;
      // Counted only once the lead's queue row, sequence, and touches all landed.
      queued += 1;
      followUps += leadFollowUps;
    } catch (err) {
      // Undo this lead's partial rows (no Touch 1 without its sequence, or vice versa).
      await sql`rollback to savepoint trickle_lead`;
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
    if (input.isSimulated !== true) {
      if (eventType === "replied") await setLeadOutreachStatus(sql, leadId, "replied");
      else if (eventType === "bounced" || eventType === "unsubscribed") await setLeadOutreachStatus(sql, leadId, "suppressed");
    }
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
