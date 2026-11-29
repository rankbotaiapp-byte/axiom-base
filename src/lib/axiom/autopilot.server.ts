import { getSql } from "@/lib/db";
import { env } from "@/lib/env.server";
import { getSessionUser } from "@/lib/auth/verify.server";
import { newId } from "@/lib/utils";
import {
  founderOfferPitchUrl,
} from "@/lib/stripe/commercial";
import { followUpBody, followUpSchedule, outreachStrategy, renderOutreachMessage, type PhoneLine } from "./funnel";
import { newStopToken, hashStopToken } from "./funnel-guard";
import { finalizeOutreachBody } from "./legal-notices";
import { outreachDestination } from "./preview-link";
import { verifyMasterPass } from "./master-bypass";
import { acceptMasterKey, bypassSecret } from "./master-bypass.server";
import { MASTER_COOKIE } from "./master-owner";
import { isPlatformOwner } from "./platform-owner.server";
import {
  balanceChannels,
  formulateProposal,
  type AutopilotLead,
  type AutopilotProposal,
} from "./autopilot";
import {
  firstNameFrom,
  renderSmsDripBody,
  smsDripSchedule,
  smsDripStorefrontPath,
} from "./sms-drip";
import {
  nextSendInstant,
  parseOutreachMode,
  planSmartSlotChunks,
  timingProfileFor,
  type OutreachMode,
} from "./outreach-queue";
import {
  demoStorefrontPath,
  outreachNicheHero,
  outreachNicheLabel,
  OUTREACH_ACTIVE_VERTICAL,
  PLUMBING_CAMPAIGN_GREETING,
  PLUMBING_CAMPAIGN_HERO,
  PLUMBING_CAMPAIGN_TEMPLATE,
  PLUMBING_LEAD_DATASET_SIZE,
  pickNextNicheBatch,
  plumbingStorefrontHref,
  tradeTypeMatchersForNiche,
  trimBatchToDailyCaps,
  type OutreachNicheId,
  isOutreachNicheId,
} from "./outreach-niche-batch";
import {
  buildOutreachFollowUp,
  buildOutreachFollowUpSms,
  buildOutreachTouch1,
  buildOutreachTouch1Sms,
  buildOutreachTouch3,
  buildOutreachTouch3Sms,
} from "./conversion-copy";
import { nicheForLead } from "./directory";
import { HOME_REGION_COUNTIES } from "./regional-roster";
import { buildAutopilotDryRun, type AutopilotDryRun, type DryCue, type DryShop } from "./autopilot-dry-run";
import { remainingCap } from "./outbound-engine";

const BATCH_LIMIT = 24;

function tradeMatchers(niche: OutreachNicheId): string {
  return tradeTypeMatchersForNiche(niche).join("|");
}

function regionClause(sql: Sql, niche: OutreachNicheId) {
  if (niche === OUTREACH_ACTIVE_VERTICAL) return sql`true`;
  return sql`county = any(string_to_array(${[...HOME_REGION_COUNTIES].join("|")}, '|'))`;
}

function tradeClause(sql: Sql, niche: OutreachNicheId) {
  const matchers = tradeMatchers(niche);
  return sql`(
    lower(trade_type) = any(string_to_array(${matchers}, '|'))
    or lower(btrim(coalesce(trade_label, ''))) = any(string_to_array(${matchers}, '|'))
  )`;
}

type Sql = Awaited<ReturnType<typeof getSql>>;

export class AutopilotError extends Error {
  status: number;
  code?: string;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function readCookie(request: Request, name: string): string {
  const part = (request.headers.get("cookie") ?? "")
    .split(";")
    .map((piece) => piece.trim())
    .find((piece) => piece.startsWith(`${name}=`));
  if (!part) return "";
  const value = part.slice(name.length + 1);
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function hostKey(host: string): string {
  const bare = host.trim().toLowerCase().replace(/:\d+$/, "").replace(/^\[|\]$/g, "");
  if (bare === "localhost" || bare === "127.0.0.1" || bare === "::1") return "loopback";
  return bare;
}

function sameDeskOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  let originHost = "";
  try {
    originHost = new URL(origin).host;
  } catch {
    return false;
  }
  const candidates = [request.headers.get("host") ?? "", (() => {
    try {
      return new URL(request.url).host;
    } catch {
      return "";
    }
  })()].filter(Boolean);
  const key = hostKey(originHost);
  return candidates.some((host) => hostKey(host) === key);
}

export function hasMasterBypass(request: Request): boolean {
  const secret = bypassSecret();
  const token = readCookie(request, MASTER_COOKIE);
  if (secret && token && verifyMasterPass(secret, token, Math.floor(Date.now() / 1000))) return true;
  const header = request.headers.get("authorization") ?? "";
  const bearer = /^Bearer\s+(\S+)$/i.exec(header.trim())?.[1] ?? "";
  return Boolean(bearer && acceptMasterKey(bearer));
}

export async function assertAutopilotDesk(request: Request): Promise<void> {
  // Automated schedulers: CRON_SECRET / OUTREACH_CRON_SECRET (timing-safe).
  const { cronTokenValid } = await import("./cron-auth.server");
  if (cronTokenValid(request)) return;

  if (!sameDeskOrigin(request)) {
    throw new AutopilotError(403, "Cross-origin master desk request");
  }
  if (hasMasterBypass(request)) return;
  const header = request.headers.get("authorization") ?? "";
  const sessionBearer = /^Bearer\s+(\S+)$/i.exec(header.trim())?.[1] ?? "";
  let user: Awaited<ReturnType<typeof getSessionUser>> = null;
  try {
    user = await getSessionUser(sessionBearer || undefined, request.headers);
  } catch (err) {
    const { SessionProbeError, DB_UNAVAILABLE_CODE, DESK_CHECK_TIMEOUT_CODE, isAbortTimeoutError } =
      await import("@/lib/auth/desk-budget");
    if (err instanceof SessionProbeError) {
      throw new AutopilotError(503, err.message, err.code);
    }
    if (isAbortTimeoutError(err)) {
      throw new AutopilotError(503, "Desk check timed out", DESK_CHECK_TIMEOUT_CODE);
    }
    const { isDatabaseUnavailable } = await import("@/lib/db");
    const { isDatabaseConfigFailure } = await import("@/lib/db-url");
    if (isDatabaseUnavailable(err) || isDatabaseConfigFailure(err)) {
      throw new AutopilotError(503, "Database is unavailable", DB_UNAVAILABLE_CODE);
    }
    throw err;
  }
  if (!user) throw new AutopilotError(401, "Missing master session");
  if (await isPlatformOwner(user.id, user.email)) return;
  const { localDevAuthAllowed } = await import("@/lib/auth/local-dev-bypass");
  if (localDevAuthAllowed()) return;
  throw new AutopilotError(403, "Email not in MASTER_ADMIN_EMAIL allowlist");
}

function modeNow(): OutreachMode {
  return parseOutreachMode(env("OUTREACH_MODE"));
}

async function countOf(sql: Sql, query: Promise<{ n: number }[]>): Promise<number> {
  try {
    const rows = await query;
    const n = Number(rows[0]?.n ?? 0);
    return Number.isFinite(n) ? n : 0;
  } catch (err) {
    if (missingRelation(err)) return 0;
    throw err;
  }
}

function missingRelation(err: unknown): boolean {
  const message = err instanceof Error ? err.message : "";
  return /does not exist|undefined_column|undefined_table/i.test(message);
}

async function metrics(sql: Sql): Promise<{ totalLeads: number; dailySent: number; remainingQueue: number }> {
  const [totalLeads, dailySent, remainingQueue] = await Promise.all([
    countOf(sql, sql<{ n: number }>`select count(*)::int as n from preloaded_leads`),
    countOf(
      sql,
      sql<{ n: number }>`
        select coalesce(sum(lead_count), 0)::int as n
        from outreach_dispatches
        where status in ('sent', 'logged')
          and sent_at >= (date_trunc('day', now() at time zone 'America/Los_Angeles') at time zone 'America/Los_Angeles')
      `,
    ),
    countOf(
      sql,
      sql<{ n: number }>`select count(*)::int as n from preloaded_leads where claimed = false`,
    ),
  ]);
  return { totalLeads, dailySent, remainingQueue };
}

type NicheBatch = {
  niche: OutreachNicheId;
  county: string;
  ready: number;
  heroVideoUrl: string;
};

async function readActiveNiche(sql: Sql): Promise<string> {
  try {
    const rows = await sql<{ active_niche: string | null }>`
      select coalesce(active_niche, '') as active_niche
      from outbound_engine_state where id = ${"master"} limit 1
    `;
    return (rows[0]?.active_niche ?? "").trim();
  } catch {
    return "";
  }
}

async function readyCountsByTrade(sql: Sql): Promise<{ niche: string; ready: number }[]> {
  const aggregate = (
    rows: { trade_type: string; trade_label: string; ready: number }[],
  ): { niche: string; ready: number }[] => {
    const counts = new Map<string, number>();
    for (const row of rows) {
      const niche = nicheForLead(row.trade_type, row.trade_label);
      counts.set(niche, (counts.get(niche) ?? 0) + (Number(row.ready) || 0));
    }
    return [...counts.entries()].map(([niche, ready]) => ({ niche, ready }));
  };
  try {
    const rows = await sql<{ trade_type: string; trade_label: string; ready: number }>`
      select trade_type, trade_label,
        count(*) filter (
          where btrim(contact_email) <> '' or btrim(contact_phone) <> ''
        )::int as ready
      from preloaded_leads
      where claimed = false
        and not exists (
          select 1 from outreach_sequences s
          where s.lead_slug = preloaded_leads.lead_slug and s.status = 'active'
        )
      group by trade_type, trade_label
    `;
    return aggregate(rows);
  } catch (err) {
    if (!missingRelation(err)) throw err;
    try {
      const rows = await sql<{ trade_type: string; trade_label: string; ready: number }>`
        select trade_type, trade_label,
          count(*) filter (
            where btrim(contact_email) <> '' or btrim(contact_phone) <> ''
          )::int as ready
        from preloaded_leads
        where claimed = false
        group by trade_type, trade_label
      `;
      return aggregate(rows);
    } catch {
      return [];
    }
  }
}

/** Today's batch is always the plumbing dataset (20,330 records). */
async function nextNicheBatch(sql: Sql): Promise<NicheBatch | null> {
  const ready = await readyCountsByTrade(sql);
  const picked = pickNextNicheBatch(ready, OUTREACH_ACTIVE_VERTICAL);
  const niche: OutreachNicheId = picked?.niche ?? OUTREACH_ACTIVE_VERTICAL;
  if (!isOutreachNicheId(niche) || niche !== OUTREACH_ACTIVE_VERTICAL) return null;
  const forced = await nextNicheBatchForced(sql, niche);
  if (forced && forced.ready > 0) return forced;
  return {
    niche,
    county: "National",
    ready: picked?.ready ?? 0,
    heroVideoUrl: outreachNicheHero(niche),
  };
}

async function nextNicheBatchForced(sql: Sql, niche: OutreachNicheId): Promise<NicheBatch | null> {
  try {
    const totals = await sql<{ ready: number }>`
      select count(*)::int as ready
      from preloaded_leads
      where claimed = false
        and ${tradeClause(sql, niche)}
        and (btrim(coalesce(contact_email, '')) <> '' or btrim(coalesce(contact_phone, '')) <> '')
    `;
    const ready = Number(totals[0]?.ready ?? 0) || 0;
    if (ready < 1) return null;
    const densest = await sql<{ county: string }>`
      select coalesce(nullif(btrim(county), ''), 'National') as county
      from preloaded_leads
      where claimed = false
        and ${tradeClause(sql, niche)}
      group by 1
      order by count(*) desc, 1 asc
      limit 1
    `;
    return {
      niche,
      county: densest[0]?.county || "National",
      ready,
      heroVideoUrl: outreachNicheHero(niche),
    };
  } catch {
    return null;
  }
}

function phoneLineOf(value: string | null | undefined, lineType?: string | null): PhoneLine | "" {
  const typed = String(lineType ?? "").trim();
  if (typed === "mobile" || typed === "nonFixedVoip") return "mobile";
  if (typed === "landline" || typed === "fixedVoip") return "landline";
  const line = String(value ?? "").trim().toLowerCase();
  return line === "mobile" || line === "landline" ? line : "";
}

async function loadLeadsForNiche(sql: Sql, niche: OutreachNicheId): Promise<AutopilotLead[]> {
  const map = (
    rows: {
      id: string;
      lead_slug: string;
      business_name: string;
      city: string;
      county: string;
      trade_type: string;
      contact_email: string | null;
      contact_phone: string | null;
      contact_name?: string | null;
      phone_line?: string | null;
      line_type?: string | null;
    }[],
  ): AutopilotLead[] =>
    rows.map((row) => ({
      id: row.id,
      leadSlug: row.lead_slug,
      businessName: row.business_name,
      city: row.city,
      county: row.county,
      tradeType: niche,
      email: row.contact_email ?? "",
      phone: row.contact_phone ?? "",
      contactName: (row.contact_name ?? "").trim(),
      phoneLine: phoneLineOf(row.phone_line, row.line_type),
    }));
  const quarantine = sql`
    not exists (
      select 1 from outreach_sequences s
      where s.lead_slug = preloaded_leads.lead_slug and s.status = 'active'
    )
    and not exists (
      select 1 from outreach_lead_quarantine q
      where (
        (btrim(q.lead_slug) <> '' and q.lead_slug = preloaded_leads.lead_slug)
        or (
          btrim(q.destination) <> '' and q.channel in ('email', 'any')
          and lower(btrim(coalesce(preloaded_leads.contact_email, ''))) = lower(q.destination)
        )
        or (
          btrim(q.destination) <> '' and q.channel in ('sms', 'any')
          and length(regexp_replace(q.destination, '\\D', '', 'g')) >= 10
          and regexp_replace(coalesce(preloaded_leads.contact_phone, ''), '\\D', '', 'g')
            like '%' || right(regexp_replace(q.destination, '\\D', '', 'g'), 10)
        )
      )
    )
  `;
  try {
    const prime = await sql<{
      id: string;
      lead_slug: string;
      business_name: string;
      city: string;
      county: string;
      trade_type: string;
      contact_email: string | null;
      contact_phone: string | null;
      contact_name: string | null;
      phone_line: string | null;
      line_type: string | null;
    }>`
      select id, lead_slug, business_name, city, county, trade_type, contact_email, contact_phone,
             coalesce(contact_name, '') as contact_name, coalesce(phone_line, '') as phone_line,
             coalesce(line_type, 'unknown') as line_type
      from preloaded_leads
      where claimed = false
        and ${regionClause(sql, niche)}
        and ${tradeClause(sql, niche)}
        and (btrim(contact_email) <> '' or btrim(contact_phone) <> '')
        and coalesce(prime_score, 0) >= 75
        and (
          qa_approved = true
          or coalesce(hero_image_status, '') in ('valid', 'regenerated')
        )
        and ${quarantine}
      order by prime_score desc, county asc, lead_slug asc
      limit ${BATCH_LIMIT}
    `;
    if (prime.length > 0) return map(prime);
    const rows = await sql<{
      id: string;
      lead_slug: string;
      business_name: string;
      city: string;
      county: string;
      trade_type: string;
      contact_email: string | null;
      contact_phone: string | null;
      contact_name: string | null;
      phone_line: string | null;
      line_type: string | null;
    }>`
      select id, lead_slug, business_name, city, county, trade_type, contact_email, contact_phone,
             coalesce(contact_name, '') as contact_name, coalesce(phone_line, '') as phone_line,
             coalesce(line_type, 'unknown') as line_type
      from preloaded_leads
      where claimed = false
        and ${regionClause(sql, niche)}
        and ${tradeClause(sql, niche)}
        and (btrim(contact_email) <> '' or btrim(contact_phone) <> '')
        and ${quarantine}
      order by county asc, lead_slug asc
      limit ${BATCH_LIMIT}
    `;
    return map(rows);
  } catch (err) {
    if (!missingRelation(err) && !missingColumn(err, "contact_name") && !missingColumn(err, "phone_line") && !missingColumn(err, "prime_score")) throw err;
    const rows = await sql<{
      id: string;
      lead_slug: string;
      business_name: string;
      city: string;
      county: string;
      trade_type: string;
      contact_email: string | null;
      contact_phone: string | null;
    }>`
      select id, lead_slug, business_name, city, county, trade_type, contact_email, contact_phone
      from preloaded_leads
      where claimed = false
        and ${regionClause(sql, niche)}
        and ${tradeClause(sql, niche)}
        and (btrim(contact_email) <> '' or btrim(contact_phone) <> '')
      order by county asc, lead_slug asc
      limit ${BATCH_LIMIT}
    `;
    return map(rows);
  }
}

function missingColumn(err: unknown, column: string): boolean {
  const message = err instanceof Error ? err.message : String(err ?? "");
  return new RegExp(column, "i").test(message) && /does not exist|undefined column/i.test(message);
}

function toProposal(
  mode: OutreachMode,
  totals: { totalLeads: number; dailySent: number; remainingQueue: number },
  county: string,
  tradeType: string,
  emailCount: number,
  smsCount: number,
): AutopilotProposal {
  const label = tradeType ? outreachNicheLabel(tradeType) : "";
  return {
    mode,
    totalLeads: totals.totalLeads,
    dailySent: totals.dailySent,
    remainingQueue: totals.remainingQueue,
    county,
    tradeType,
    tradeLabel: label,
    emailCount,
    smsCount,
    summary: formulateProposal({
      mode,
      ...totals,
      county,
      tradeLabel: label,
      emailCount,
      smsCount,
    }),
  };
}

export async function readAutopilot(request: Request): Promise<AutopilotProposal> {
  await assertAutopilotDesk(request);
  const sql = await getSql();
  const totals = await metrics(sql);
  const mode = modeNow();
  const batch = await nextNicheBatch(sql);
  if (!batch) return toProposal(mode, totals, "", "", 0, 0);
  const split = balanceChannels(await loadLeadsForNiche(sql, batch.niche));
  return toProposal(mode, totals, batch.county, batch.niche, split.email.length, split.sms.length);
}

function messageFor(
  lead: AutopilotLead,
  channel: "email" | "sms",
  origin: string,
  niche: OutreachNicheId,
): { leadSlug: string; to: string; subject: string; body: string } {
  const base = origin.replace(/\/$/, "");
  const demoPath = demoStorefrontPath({
    niche,
    businessName: lead.businessName,
    leadSlug: lead.leadSlug,
    leadId: lead.id,
    city: lead.city,
    county: lead.county,
    tradeLabel: outreachNicheLabel(niche),
    phone: lead.phone,
    email: lead.email,
  });
  const url =
    outreachDestination(origin, {
      businessName: lead.businessName,
      tradeType: niche,
      tradeLabel: outreachNicheLabel(niche),
      county: lead.county,
      leadSlug: lead.leadSlug,
      leadId: lead.id,
      city: lead.city,
      phone: lead.phone,
      greet: true,
      trade: outreachNicheLabel(niche),
    }) ||
    `${base}${demoPath}` ||
    founderOfferPitchUrl(origin, { leadSlug: lead.leadSlug, county: lead.county });
  if (channel === "sms") {
    const dripUrl = smsDripStorefrontPath({
      niche,
      businessName: lead.businessName,
      leadSlug: lead.leadSlug,
      leadId: lead.id,
      city: lead.city,
      county: lead.county,
      tradeLabel: outreachNicheLabel(niche),
      phone: lead.phone,
      email: lead.email,
      origin,
    });
    // Conversion copy: one GSM-7 segment of hook before the link; no founder-video attachments.
    const body = buildOutreachTouch1Sms({
      businessName: lead.businessName,
      firstName: lead.contactName,
      niche,
      demoUrl: dripUrl || url,
    });
    return {
      leadSlug: lead.leadSlug,
      to: lead.phone,
      subject: "",
      body: finalizeOutreachBody(body, "sms"),
    };
  }
  // Touch 1 cold email: plain text (Resend `text` only), <= 85 words, no asset/HTML appendix.
  const touch1 = buildOutreachTouch1({
    businessName: lead.businessName,
    firstName: lead.contactName,
    city: lead.city,
    niche,
    demoUrl: url,
  });
  return {
    leadSlug: lead.leadSlug,
    to: lead.email,
    subject: touch1.subject.slice(0, 200),
    body: finalizeOutreachBody(touch1.text, "email"),
  };
}

export async function dispatchAutopilot(request: Request): Promise<
  AutopilotProposal & { queued: number; sequences: number; niche: string; heroVideoUrl: string }
> {
  await assertAutopilotDesk(request);
  const sql = await getSql();
  const batch = await nextNicheBatch(sql);
  if (!batch) throw new AutopilotError(409, "No contactable leads are ready for a niche batch");
  const niche = batch.niche;
  const mode = modeNow();
  const engine = await import("./outbound-engine.server");
  const shot = await engine.readOutboundEngine(request);
  const { occupancyToday } = await import("./outreach-scheduler.server");
  const smsOcc = await occupancyToday(sql, "sms");
  const emailOcc = await occupancyToday(sql, "email");
  let split = balanceChannels(await loadLeadsForNiche(sql, niche));
  split = trimBatchToDailyCaps(split, {
    emailRemaining: Math.min(emailOcc.remaining, remainingCap(shot.metrics.emailSentToday, shot.state.emailDailyCap)),
    smsRemaining: Math.min(smsOcc.remaining, remainingCap(shot.metrics.smsSentToday, shot.state.smsDailyCap)),
  });
  const queued = split.email.length + split.sms.length;
  if (queued === 0) {
    throw new AutopilotError(409, `Daily caps are full or no ${outreachNicheLabel(niche)} leads remain today`);
  }

  const { readOutreachConfig, ensureOutreachWorker, drainOutreachQueue } = await import("./outreach-queue.server");
  const { resolvePublicAppOrigin } = await import("./public-app-url");
  const config = readOutreachConfig();
  const origin = resolvePublicAppOrigin(new URL(request.url).origin);
  const campaignId = newId("cmp");
  const draft = outreachStrategy("done-for-you");
  const totals = await metrics(sql);
  const proposal = toProposal(mode, totals, batch.county, niche, split.email.length, split.sms.length);

  await engine.setActiveOutreachNiche(request, niche);
  await sql`
    insert into outreach_campaigns (id, county, trade_type, lead_count, status, template)
    values (
      ${campaignId},
      ${batch.county},
      ${niche},
      ${queued},
      ${mode},
      ${JSON.stringify({
        strategy: draft.id,
        channel: "split",
        queue: "plumbing-dataset",
        niche,
        hero: PLUMBING_CAMPAIGN_HERO,
        greeting: PLUMBING_CAMPAIGN_GREETING,
        template: PLUMBING_CAMPAIGN_TEMPLATE,
        mode,
        slots: config.slotLabels,
        caps: { sms: config.smsDailyCap, email: config.emailDailyCap },
      })}
    )
  `;

  const started = new Date();
  const planned: {
    channel: "email" | "sms";
    messages: { leadSlug: string; to: string; subject: string; body: string }[];
    scheduledAt: string;
    profile: string;
    leads: AutopilotLead[];
  }[] = [];
  for (const channel of ["email", "sms"] as const) {
    const dailyCap = channel === "sms" ? config.smsDailyCap : config.emailDailyCap;
    const chunks = planSmartSlotChunks(split[channel], {
      chunkSize: config.chunkSize,
      start: started,
      slots: config.slots,
      dailyCap,
      timing: "immediate",
    });
    for (const chunk of chunks) {
      planned.push({
        channel,
        messages: chunk.items.map((lead) => messageFor(lead, channel, origin, niche)),
        scheduledAt: chunk.scheduledAt,
        profile: chunk.profile,
        leads: chunk.items,
      });
    }
  }
  planned.sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));

  let sequences = 0;
  for (let index = 0; index < planned.length; index += 1) {
    const chunk = planned[index];
    if (!chunk) continue;
    await sql`
      insert into outreach_dispatches (
        id, campaign_id, channel, mode, chunk_index, chunk_count, lead_count,
        interval_seconds, payload, status, scheduled_at, county, timing, profile
      ) values (
        ${newId("dsp")}, ${campaignId}, ${chunk.channel}, ${mode}, ${index}, ${planned.length},
        ${chunk.messages.length}, ${config.intervalSeconds}, ${JSON.stringify(chunk.messages)},
        ${"queued"}, ${chunk.scheduledAt}, ${batch.county}, ${"immediate"}, ${chunk.profile}
      )
    `;
    for (const lead of chunk.leads) {
      const sequenceId = newId("seq");
      const stopToken = newStopToken();
      const stopHash = await hashStopToken(stopToken);
      await sql`
        insert into outreach_sequences (
          id, lead_slug, campaign_id, channel, county, trade_type, strategy, status, stop_token_hash, timing
        ) values (
          ${sequenceId}, ${lead.leadSlug}, ${campaignId}, ${chunk.channel},
          ${lead.county || batch.county}, ${niche}, ${draft.id}, ${"active"}, ${stopHash}, ${"immediate"}
        )
      `;
      const anchorIso = chunk.scheduledAt;
      const anchor = new Date(anchorIso);
      const profile = timingProfileFor(niche);
      const dayZero = messageFor(lead, chunk.channel, origin, niche);

      if (chunk.channel === "sms") {
        // SMS-first 3-step drip: Day 1 preview → Day 3 check-in → Day 7 missed-call hook.
        const dripUrl = smsDripStorefrontPath({
          niche,
          businessName: lead.businessName,
          leadSlug: lead.leadSlug,
          leadId: lead.id,
          city: lead.city,
          county: lead.county,
          tradeLabel: outreachNicheLabel(niche),
          phone: lead.phone,
          email: lead.email,
          origin,
        });
        const dripTokens = {
          firstName: firstNameFrom(lead.contactName ?? "", lead.businessName),
          business: lead.businessName,
          url: dripUrl,
          trade: outreachNicheLabel(niche),
          city: lead.city,
        };
        for (const item of smsDripSchedule(anchor)) {
          const nominal = new Date(anchor.getTime() + item.step.offsetDays * 86_400_000);
          const scheduledAt =
            item.step.offsetDays === 0 || Number.isNaN(nominal.getTime())
              ? anchorIso
              : nextSendInstant(nominal, "immediate", profile).toISOString();
          // Touch 2 (day 3) = ROI follow-up, Touch 3 (day 7) = breakup. Day 1 is Touch 1 (dayZero).
          const smsTouch = {
            businessName: lead.businessName,
            firstName: lead.contactName,
            niche,
            demoUrl: dripUrl,
          };
          const body =
            item.step.offsetDays === 0
              ? dayZero.body
              : item.step.id === "day3-checkin"
                ? finalizeOutreachBody(buildOutreachFollowUpSms(smsTouch), "sms")
                : item.step.id === "day7-missed-call"
                  ? finalizeOutreachBody(buildOutreachTouch3Sms(smsTouch), "sms")
                  : finalizeOutreachBody(renderSmsDripBody(item.step, dripTokens), "sms");
          await sql`
            insert into outreach_touches (id, sequence_id, step, label, status, scheduled_at, body)
            values (
              ${newId("tch")}, ${sequenceId}, ${item.step.day}, ${item.step.label},
              ${"scheduled"}, ${scheduledAt}, ${body}
            )
          `;
        }
      } else {
        const plan = followUpSchedule(anchor);
        for (const step of plan) {
          const nominal = new Date(anchor.getTime() + step.day * 86_400_000);
          const scheduledAt =
            step.day === 0 || Number.isNaN(nominal.getTime())
              ? anchorIso
              : nextSendInstant(nominal, "immediate", profile).toISOString();
          const template = followUpBody(step.day, "email", {
            text: dayZero.body,
            emailSubject: dayZero.subject || draft.emailSubject,
            emailBody: dayZero.body,
          });
          const previewUrl = dayZero.body.match(/https?:\/\/\S+/)?.[0] ?? "";
          const emailTouch = {
            businessName: lead.businessName,
            firstName: lead.contactName,
            niche,
            demoUrl: previewUrl,
          };
          const roiFollowUp =
            step.day === 3
              ? buildOutreachFollowUp(emailTouch)
              : step.day === 7
                ? buildOutreachTouch3(emailTouch)
                : null;
          const body =
            step.day === 0
              ? `${dayZero.subject}\n\n${dayZero.body}`
              : roiFollowUp
                ? finalizeOutreachBody(`${roiFollowUp.subject}\n\n${roiFollowUp.text}`, "email")
                : renderOutreachMessage(template, {
                  business: lead.businessName,
                  url: dayZero.body.match(/https?:\/\/\S+/)?.[0] ?? "",
                  trade: outreachNicheLabel(niche),
                  county: lead.county,
                  city: lead.city,
                  owner: lead.contactName || lead.businessName,
                  reviews: "no public reviews",
                  website: "no website listed",
                  line: "listed number",
                });
          await sql`
            insert into outreach_touches (id, sequence_id, step, label, status, scheduled_at, body)
            values (
              ${newId("tch")}, ${sequenceId}, ${step.day}, ${step.label},
              ${"scheduled"}, ${scheduledAt}, ${body}
            )
          `;
        }
      }
      sequences += 1;
    }
  }

  const queueRows = planned.flatMap((chunk) =>
    chunk.leads.map((lead) => ({
      businessName: lead.businessName,
      phone: lead.phone ?? "",
      email: lead.email ?? "",
      niche,
      channel: chunk.channel,
      leadSlug: lead.leadSlug,
      campaignId,
    })),
  );
  const { enqueueOutreachBatch, processOutreachQueue } = await import("./outreach-scheduler.server");
  await enqueueOutreachBatch(sql, queueRows).catch(() => 0);
  await processOutreachQueue(sql).catch(() => ({ processed: 0, sent: 0, failed: 0, rateLimited: 0 }));

  ensureOutreachWorker();
  // Manual dispatch: release due chunks now (simulation → mock logs only).
  for (let i = 0; i < 12; i += 1) {
    const released = await drainOutreachQueue(sql, origin).catch(() => ({ released: false }));
    if (!released.released) break;
  }
  const confirmed = toProposal(mode, proposal, batch.county, niche, split.email.length, split.sms.length);
  await import("./hero-motion-studio.server")
    .then((mod) => mod.tickArmedAiHeroes())
    .catch(() => 0);
  await import("./shop-autopilot.server")
    .then((mod) => mod.queueAutopilotSocialClips())
    .catch(() => ({ queued: 0 }));
  return { ...confirmed, queued, sequences, niche, heroVideoUrl: batch.heroVideoUrl };
}

export type PlumbingQueueSnapshot = {
  niche: "plumbing";
  catalogSize: number;
  loaded: number;
  ready: number;
  heroVideoUrl: string;
  greetingVideoUrl: string;
  template: string;
  samples: Array<{ slug: string; business: string; city: string; href: string }>;
};

export async function readPlumbingQueue(sql?: Sql): Promise<PlumbingQueueSnapshot> {
  const db = sql ?? (await getSql());
  let loaded = 0;
  let ready = 0;
  let samples: PlumbingQueueSnapshot["samples"] = [];
  try {
    const totals = await db<{ loaded: number; ready: number }>`
      select
        count(*)::int as loaded,
        count(*) filter (
          where claimed = false
            and (btrim(coalesce(contact_email, '')) <> '' or btrim(coalesce(contact_phone, '')) <> '')
        )::int as ready
      from preloaded_leads
      where ${tradeClause(db, OUTREACH_ACTIVE_VERTICAL)}
    `;
    loaded = Number(totals[0]?.loaded ?? 0) || 0;
    ready = Number(totals[0]?.ready ?? 0) || 0;
    const rows = await db<{ lead_slug: string; business_name: string; city: string }>`
      select lead_slug, business_name, coalesce(city, '') as city
      from preloaded_leads
      where ${tradeClause(db, OUTREACH_ACTIVE_VERTICAL)}
      order by claimed asc, lead_slug asc
      limit 8
    `;
    samples = rows.map((row) => ({
      slug: row.lead_slug,
      business: row.business_name,
      city: row.city,
      href: plumbingStorefrontHref(row.lead_slug),
    }));
  } catch {
    loaded = 0;
    ready = 0;
  }
  return {
    niche: "plumbing",
    catalogSize: Math.max(loaded, PLUMBING_LEAD_DATASET_SIZE),
    loaded,
    ready,
    heroVideoUrl: PLUMBING_CAMPAIGN_HERO,
    greetingVideoUrl: PLUMBING_CAMPAIGN_GREETING,
    template: PLUMBING_CAMPAIGN_TEMPLATE,
    samples,
  };
}

/** Selecting Plumbing on the master desk: pin the 20k+ dataset as the live queue. */
export async function activatePlumbingQueue(request: Request): Promise<PlumbingQueueSnapshot> {
  await assertAutopilotDesk(request);
  const sql = await getSql();
  const engine = await import("./outbound-engine.server");
  await engine.setActiveOutreachNiche(request, OUTREACH_ACTIVE_VERTICAL);
  return readPlumbingQueue(sql);
}

/**
 * One-click trickle: bind plumbing, enqueue today's cap, drain in parallel chunks of 6.
 */
export async function sendTrickleOutreach(request: Request) {
  await activatePlumbingQueue(request);
  return automateOutreach(request);
}

/**
 * Single-click Automate: preload the sequence queue, open the trickle worker,
 * and (in simulation) process due chunks through mock logs only.
 */
export async function automateOutreach(request: Request): Promise<
  AutopilotProposal & {
    queued: number;
    sequences: number;
    worker: "started";
    simulation: boolean;
    slots: string[];
  }
> {
  await assertAutopilotDesk(request);
  const engine = await import("./outbound-engine.server");
  await engine.setOutboundPaused(request, false);
  const { ensureOutreachWorker, readOutreachConfig, drainOutreachQueue, drainNurtureTouches } = await import(
    "./outreach-queue.server"
  );
  ensureOutreachWorker();
  const dispatched = await dispatchAutopilot(request);
  const config = readOutreachConfig();
  const simulation = config.mode !== "live";
  if (simulation) {
    const sql = await getSql();
    // Walk due simulation chunks without calling Twilio/Resend.
    for (let i = 0; i < 8; i += 1) {
      const released = await drainOutreachQueue(sql).catch(() => ({ released: false }));
      if (!released.released) break;
    }
    await drainNurtureTouches(sql).catch(() => ({ released: 0 }));
  }
  return {
    ...dispatched,
    worker: "started",
    simulation,
    slots: config.slotLabels,
  };
}

async function rowsOrEmpty<T>(query: Promise<T[]>): Promise<T[]> {
  try {
    return await query;
  } catch (err) {
    if (missingRelation(err)) return [];
    throw err;
  }
}

/**
 * Read active shops, pending cues, and home-county leads.
 * Writes simulation lines to outreach_events. Never calls Twilio or Resend.
 */
export async function simulateAutopilot(request: Request): Promise<AutopilotDryRun & { logged: number }> {
  await assertAutopilotDesk(request);
  const sql = await getSql();
  const origin = new URL(request.url).origin;
  const shops = await rowsOrEmpty(
    sql<DryShop>`
      select s.id, s.slug, s.name, s.niche, coalesce(b.status, 'trialing') as billing
      from shops s
      left join shop_billing b on b.shop_id = s.id
      where coalesce(b.status, 'trialing') in ('active', 'trialing')
      order by s.slug asc
      limit 40
    `,
  );
  const social = await rowsOrEmpty(
    sql<{ id: string; slug: string; caption: string; status: string }>`
      select p.id, s.slug, p.caption, p.status
      from shop_social_posts p
      join shops s on s.id = p.shop_id
      where p.status in ('draft', 'pending', 'queued')
      order by p.created_at asc
      limit 24
    `,
  );
  const queued = await rowsOrEmpty(
    sql<{ id: string; county: string; channel: string; status: string }>`
      select id, county, channel, status
      from outreach_dispatches
      where status = 'queued'
      order by scheduled_at asc
      limit 24
    `,
  );
  const countyKeys = HOME_REGION_COUNTIES.flatMap((county) => [county.toLowerCase(), county.toLowerCase().replace(/ county$/, "")]).join("|");
  const leads = await rowsOrEmpty(
    sql<{
      id: string;
      lead_slug: string;
      business_name: string;
      city: string;
      county: string;
      trade_type: string;
      contact_email: string | null;
      contact_phone: string | null;
    }>`
      select id, lead_slug, business_name, city, county, trade_type, contact_email, contact_phone
      from preloaded_leads
      where claimed = false
        and lower(county) = any(string_to_array(${countyKeys}, '|'))
        and (btrim(coalesce(contact_email, '')) <> '' or btrim(coalesce(contact_phone, '')) <> '')
      order by county asc, lead_slug asc
      limit 72
    `,
  );
  const cues: DryCue[] = [
    ...social.map((row) => ({
      kind: "social" as const,
      id: row.id,
      shopSlug: row.slug,
      county: "",
      status: row.status,
      detail: row.caption.slice(0, 80),
    })),
    ...queued.map((row) => ({
      kind: "outreach" as const,
      id: row.id,
      shopSlug: "",
      county: row.county,
      status: row.status,
      detail: row.channel,
    })),
  ];
  const run = buildAutopilotDryRun({
    shops,
    cues,
    origin,
    leads: leads.map((row) => ({
      id: row.id,
      leadSlug: row.lead_slug,
      businessName: row.business_name,
      city: row.city,
      county: row.county,
      tradeType: row.trade_type,
      email: row.contact_email ?? "",
      phone: row.contact_phone ?? "",
    })),
  });
  let logged = 0;
  for (const line of run.logs) {
    try {
      await sql`
        insert into outreach_events (id, county, channel, summary, status)
        values (${newId("dry")}, ${line.county}, ${line.channel}, ${line.summary}, ${line.status})
      `;
      logged += 1;
    } catch (err) {
      if (!missingRelation(err)) throw err;
    }
  }
  return { ...run, logged };
}
