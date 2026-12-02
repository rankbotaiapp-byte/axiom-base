import "server-only";
import { getSql } from "@/lib/db";
import { newId } from "@/lib/utils";
import { AutopilotError, assertAutopilotDesk } from "./autopilot.server";
import { generateAxiomUpgradeHero, hostLeadPhotoDataUrl, hostLeadPhotoFromUrl } from "./ai-client";
import {
  axiomUpgradePrompt,
  sanitizeHeroTwist,
  effectiveDailyCap,
  executiveHeadline,
  extractImageCandidates,
  isPublicWebUrl,
  isValidLeadEmail,
  nextRecommendedAction,
  normalizeWebsite,
  parseContentDraftAction,
  parseWarmupBatchSize,
  pickContentDrafts,
  renderCockpitEmail,
  type CockpitEmail,
  type CockpitStats,
} from "./daily-cockpit";
import { resolveLeadHero } from "./lead-hero";
import { parseDatasetImages, VISUAL_MODE_CUSTOM, VISUAL_STATUS_APPROVED } from "./outreach-desk";
import { resolvePublicAppOrigin } from "./public-app-url";
import { signUnsubscribeToken } from "./unsubscribe";

type Sql = Awaited<ReturnType<typeof getSql>>;

function missingCockpitTable(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return /cockpit_leads|content_drafts|sms_opt_ins/i.test(message) && /does not exist/i.test(message);
}

function rethrow(err: unknown): never {
  if (missingCockpitTable(err)) {
    throw new AutopilotError(503, "Run migration 0123_daily_cockpit first (it applies on the next deploy).");
  }
  throw err;
}

function iso(value: unknown): string | null {
  if (value == null) return null;
  if (value instanceof Date) return value.toISOString();
  return String(value) || null;
}

function publicOrigin(): string {
  return resolvePublicAppOrigin().replace(/\/$/, "");
}

function absoluteHttps(url: string, origin: string): string {
  const value = (url || "").trim();
  if (!value) return "";
  if (/^https:\/\//i.test(value)) return value;
  if (value.startsWith("/") && /^https:\/\//i.test(origin)) return `${origin}${value}`;
  return "";
}

export function unsubscribeUrlFor(email: string, origin = publicOrigin()): string {
  const address = email.trim().toLowerCase();
  const token = signUnsubscribeToken(address);
  if (!token || !origin) return "";
  const url = new URL("/api/unsubscribe", `${origin}/`);
  url.searchParams.set("email", address);
  url.searchParams.set("token", token);
  return url.toString();
}

// ---------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------

type CockpitRow = {
  id: string;
  lead_slug: string;
  business_name: string;
  trade: string;
  city: string;
  state: string;
  contact_email: string;
  contact_phone: string;
  website: string;
  dataset_images: unknown;
  hero_image_url: string | null;
  visual_mode: string | null;
  visual_status: string | null;
  batch_date: unknown;
  source_url: string;
  source_kind: string;
  hero_url: string;
  hero_status: string;
  hero_detail: string;
  approved: boolean;
  emailed_at: unknown;
};

export type CockpitLead = {
  slug: string;
  businessName: string;
  trade: string;
  city: string;
  state: string;
  email: string;
  website: string;
  sourceUrl: string;
  sourceKind: string;
  heroUrl: string;
  heroStatus: string;
  heroDetail: string;
  /** What the email and preview show right now: upgraded hero, else the niche fallback. */
  displayHeroUrl: string;
  approved: boolean;
  emailedAt: string | null;
  batchDate: string | null;
};

/** Today's batch plus anything approved but not yet emailed (carries over to the next day). */
async function readCockpitRows(sql: Sql, slug = ""): Promise<CockpitRow[]> {
  return sql<CockpitRow>`
    select l.id, l.lead_slug, l.business_name,
           coalesce(nullif(btrim(l.niche), ''), l.trade_type, '') as trade,
           coalesce(l.city, '') as city, coalesce(l.state, '') as state,
           coalesce(l.contact_email, '') as contact_email, coalesce(l.contact_phone, '') as contact_phone,
           coalesce(l.website, '') as website, l.dataset_images,
           l.hero_image_url, l.visual_mode, l.visual_status,
           c.batch_date, c.source_url, c.source_kind, c.hero_url, c.hero_status, c.hero_detail,
           c.approved, c.emailed_at
    from cockpit_leads c
    join preloaded_leads l on l.lead_slug = c.lead_slug
    where (${slug} <> '' and c.lead_slug = ${slug})
       or (${slug} = '' and (
            c.batch_date = (now() at time zone 'America/Los_Angeles')::date
            or (c.approved = true and c.emailed_at is null)
          ))
    order by c.batch_date desc, c.created_at asc
    limit 60
  `;
}

function displayHero(row: CockpitRow, origin: string): string {
  if (row.hero_status === "ready" && /^https:\/\//i.test(row.hero_url ?? "")) return row.hero_url;
  const hero = resolveLeadHero({
    leadSlug: row.lead_slug,
    niche: row.trade || "plumbing",
    visualMode: row.visual_mode,
    visualStatus: row.visual_status,
    heroImageUrl: row.hero_image_url,
    businessName: row.business_name,
    phone: row.contact_phone,
  });
  return absoluteHttps(hero.stillUrl, origin);
}

function toLead(row: CockpitRow, origin: string): CockpitLead {
  return {
    slug: row.lead_slug,
    businessName: row.business_name ?? "",
    trade: row.trade ?? "",
    city: row.city ?? "",
    state: row.state ?? "",
    email: (row.contact_email ?? "").trim(),
    website: normalizeWebsite(row.website),
    sourceUrl: row.source_url ?? "",
    sourceKind: row.source_kind ?? "",
    heroUrl: row.hero_status === "ready" ? row.hero_url : "",
    heroStatus: row.hero_status ?? "none",
    heroDetail: row.hero_detail ?? "",
    displayHeroUrl: displayHero(row, origin),
    approved: Boolean(row.approved),
    emailedAt: iso(row.emailed_at),
    batchDate: iso(row.batch_date)?.slice(0, 10) ?? null,
  };
}

async function requireRow(sql: Sql, slug: string): Promise<CockpitRow> {
  const clean = slug.trim();
  if (!clean) throw new AutopilotError(400, "Pick a lead first.");
  let rows: CockpitRow[];
  try {
    rows = await readCockpitRows(sql, clean);
  } catch (err) {
    rethrow(err);
  }
  const row = rows[0];
  if (!row) throw new AutopilotError(404, "That lead is not in today's batch.");
  return row;
}

// ---------------------------------------------------------------------------
// Step 1: load batch
// ---------------------------------------------------------------------------

export type BatchFilters = { trade?: string; state?: string; city?: string; size?: unknown };

export async function loadCockpitBatch(request: Request, filters: BatchFilters): Promise<{ added: number; leads: CockpitLead[] }> {
  await assertAutopilotDesk(request);
  const sql = await getSql();
  const size = parseWarmupBatchSize(filters.size);
  const trade = (filters.trade ?? "").trim().toLowerCase().slice(0, 40);
  const state = (filters.state ?? "").trim().toUpperCase().slice(0, 20);
  const city = (filters.city ?? "").trim().toLowerCase().slice(0, 60);
  let candidates: { lead_slug: string; contact_email: string }[];
  try {
    candidates = await sql<{ lead_slug: string; contact_email: string }>`
      select l.lead_slug, coalesce(l.contact_email, '') as contact_email
      from preloaded_leads l
      where l.claimed = false
        and coalesce(l.active, true) = true
        and btrim(coalesce(l.lead_slug, '')) <> ''
        and coalesce(l.contact_email, '') like '%_@_%._%'
        and (${trade} = '' or lower(coalesce(l.niche, '') || ' ' || coalesce(l.trade_type, '')) like ${`%${trade}%`})
        and (${state} = '' or upper(btrim(coalesce(l.state, ''))) = ${state})
        and (${city} = '' or lower(btrim(coalesce(l.city, ''))) like ${`%${city}%`})
        and not exists (select 1 from cockpit_leads c where c.lead_slug = l.lead_slug)
        and not exists (select 1 from outreach_queue q where q.lead_slug = l.lead_slug)
        and not exists (
          select 1 from outreach_sequences s where s.lead_slug = l.lead_slug and s.status in ('active', 'paused', 'complete')
        )
        and not exists (select 1 from outreach_lead_quarantine qq where qq.lead_slug = l.lead_slug)
        and not exists (
          select 1 from outreach_suppressions sp
          where btrim(sp.email) <> '' and lower(sp.email) = lower(btrim(l.contact_email))
        )
      order by coalesce(l.qa_approved, false) desc, coalesce(l.prime_score, 0) desc, l.lead_slug asc
      limit ${size * 4}
    `;
  } catch (err) {
    rethrow(err);
  }
  const picked = candidates.filter((row) => isValidLeadEmail(row.contact_email)).slice(0, size);
  let added = 0;
  for (const row of picked) {
    const inserted = await sql<{ lead_slug: string }>`
      insert into cockpit_leads (lead_slug) values (${row.lead_slug})
      on conflict (lead_slug) do nothing
      returning lead_slug
    `;
    if (inserted[0]) added += 1;
  }
  const origin = publicOrigin();
  return { added, leads: (await readCockpitRows(sql)).map((row) => toLead(row, origin)) };
}

export async function removeCockpitLead(request: Request, slug: string): Promise<void> {
  await assertAutopilotDesk(request);
  const sql = await getSql();
  const row = await requireRow(sql, slug);
  if (row.emailed_at) throw new AutopilotError(409, "Already emailed; it stays on the record.");
  await sql`delete from cockpit_leads where lead_slug = ${row.lead_slug} and emailed_at is null`;
}

// ---------------------------------------------------------------------------
// Step 2: photos + Axiom Upgrade Hero
// ---------------------------------------------------------------------------

async function fetchPublicHtml(start: string): Promise<{ html: string; url: string } | null> {
  let url = start;
  for (let hop = 0; hop < 4; hop += 1) {
    if (!isPublicWebUrl(url)) return null;
    const res = await fetch(url, {
      redirect: "manual",
      headers: { "user-agent": "Mozilla/5.0 (compatible; AxiomPreview/1.0)", accept: "text/html" },
      signal: AbortSignal.timeout(8000),
    }).catch(() => null);
    if (!res) return null;
    if (res.status >= 300 && res.status < 400) {
      const next = res.headers.get("location");
      if (!next) return null;
      url = new URL(next, url).toString();
      continue;
    }
    if (!res.ok || !/text\/html/i.test(res.headers.get("content-type") || "")) return null;
    const html = (await res.text()).slice(0, 1_500_000);
    return { html, url };
  }
  return null;
}

export async function findPhotoCandidates(request: Request, slug: string): Promise<{ candidates: string[]; website: string; note: string }> {
  await assertAutopilotDesk(request);
  const sql = await getSql();
  const row = await requireRow(sql, slug);
  const fromDataset = parseDatasetImages(row.dataset_images).filter((url) => /^https:\/\//i.test(url));
  const website = normalizeWebsite(row.website);
  let fromWeb: string[] = [];
  let note = "";
  if (website) {
    const page = await fetchPublicHtml(website);
    if (page) fromWeb = extractImageCandidates(page.html, page.url, 8);
    else note = "Their website did not load. Paste or drop a screenshot instead.";
  } else {
    note = "No website on file. Paste or drop a screenshot of their truck or storefront.";
  }
  const candidates = [...new Set([...fromWeb, ...fromDataset])].slice(0, 10);
  if (!candidates.length && !note) note = "No usable photos found. Paste or drop a screenshot instead.";
  return { candidates, website, note };
}

export async function setCockpitSource(
  request: Request,
  slug: string,
  input: { url?: unknown; dataUrl?: unknown },
): Promise<CockpitLead> {
  await assertAutopilotDesk(request);
  const sql = await getSql();
  const row = await requireRow(sql, slug);
  let hosted = "";
  let kind: "web" | "upload" = "web";
  try {
    if (typeof input.dataUrl === "string" && input.dataUrl.startsWith("data:")) {
      kind = "upload";
      hosted = await hostLeadPhotoDataUrl(row.lead_slug, input.dataUrl);
    } else if (typeof input.url === "string" && isPublicWebUrl(input.url.trim())) {
      hosted = await hostLeadPhotoFromUrl(row.lead_slug, input.url.trim());
    } else {
      throw new AutopilotError(400, "Pick a photo, or paste/drop a screenshot.");
    }
  } catch (err) {
    if (err instanceof AutopilotError) throw err;
    throw new AutopilotError(400, err instanceof Error ? err.message : "Photo upload failed.");
  }
  await sql`
    update cockpit_leads
    set source_url = ${hosted}, source_kind = ${kind}, hero_detail = '', updated_at = now()
    where lead_slug = ${row.lead_slug}
  `;
  return toLead(await requireRow(sql, row.lead_slug), publicOrigin());
}

export async function upgradeCockpitHero(request: Request, slug: string, twist?: unknown): Promise<CockpitLead> {
  await assertAutopilotDesk(request);
  const sql = await getSql();
  const row = await requireRow(sql, slug);
  if (!/^https:\/\//i.test(row.source_url ?? "")) throw new AutopilotError(400, "Pick or drop a photo for this lead first.");
  const prompt = axiomUpgradePrompt({ businessName: row.business_name, niche: row.trade, twist: sanitizeHeroTwist(twist) });
  let imageUrl: string;
  try {
    imageUrl = (await generateAxiomUpgradeHero({ leadSlug: row.lead_slug, sourceImageUrl: row.source_url, prompt })).imageUrl;
  } catch (err) {
    const detail = err instanceof Error ? err.message.slice(0, 240) : "Upgrade failed";
    await sql`
      update cockpit_leads set hero_status = 'failed', hero_detail = ${detail}, updated_at = now()
      where lead_slug = ${row.lead_slug}
    `;
    throw new AutopilotError(502, `Axiom Upgrade failed: ${detail}`);
  }
  await sql`
    update cockpit_leads
    set hero_url = ${imageUrl}, hero_status = 'ready', hero_detail = '', updated_at = now()
    where lead_slug = ${row.lead_slug}
  `;
  // Same hero on the lead's /t/{slug} preview (resolveLeadHero: approved custom hero wins).
  try {
    await sql`
      update preloaded_leads
      set hero_image_url = ${imageUrl}, visual_mode = ${VISUAL_MODE_CUSTOM}, visual_status = ${VISUAL_STATUS_APPROVED}
      where lead_slug = ${row.lead_slug}
    `;
  } catch (err) {
    console.warn("[cockpit] preview hero not linked", err instanceof Error ? err.message.slice(0, 120) : err);
  }
  return toLead(await requireRow(sql, row.lead_slug), publicOrigin());
}

// ---------------------------------------------------------------------------
// Step 3: preview + approve
// ---------------------------------------------------------------------------

function emailForRow(row: CockpitRow, origin: string): CockpitEmail {
  return renderCockpitEmail({
    businessName: row.business_name,
    slug: row.lead_slug,
    niche: row.trade,
    heroUrl: displayHero(row, origin),
    unsubscribeUrl: unsubscribeUrlFor(row.contact_email, origin),
  });
}

export async function previewCockpitEmail(
  request: Request,
  slug: string,
): Promise<CockpitEmail & { to: string; from: string; replyTo: string }> {
  await assertAutopilotDesk(request);
  const sql = await getSql();
  const row = await requireRow(sql, slug);
  const { env, resendReplyTo } = await import("@/lib/env.server");
  return {
    ...emailForRow(row, publicOrigin()),
    to: row.contact_email,
    from: env("RESEND_FROM") || "(RESEND_FROM not set)",
    replyTo: resendReplyTo(),
  };
}

export async function setCockpitApproval(request: Request, slug: string, approved: boolean): Promise<CockpitLead> {
  await assertAutopilotDesk(request);
  const sql = await getSql();
  const row = await requireRow(sql, slug);
  if (row.emailed_at) throw new AutopilotError(409, "Already emailed.");
  if (approved && !isValidLeadEmail(row.contact_email)) throw new AutopilotError(400, "This lead has no valid email.");
  await sql`
    update cockpit_leads
    set approved = ${approved}, approved_at = ${approved ? new Date().toISOString() : null}, updated_at = now()
    where lead_slug = ${row.lead_slug}
  `;
  return toLead(await requireRow(sql, row.lead_slug), publicOrigin());
}

// ---------------------------------------------------------------------------
// Send path (outreach-scheduler + trickle)
// ---------------------------------------------------------------------------

/** The exact approved email for a cockpit lead, or null when the lead is not an approved cockpit lead. */
export async function cockpitEmailForSend(
  sql: Sql,
  slug: string,
): Promise<(CockpitEmail & { unsubscribeUrl: string }) | null> {
  if (!slug.trim()) return null;
  try {
    const rows = await readCockpitRows(sql, slug.trim());
    const row = rows[0];
    if (!row || !row.approved) return null;
    const origin = publicOrigin();
    return { ...emailForRow(row, origin), unsubscribeUrl: unsubscribeUrlFor(row.contact_email, origin) };
  } catch {
    return null;
  }
}

export async function markCockpitEmailed(sql: Sql, slug: string): Promise<void> {
  await sql`
    update cockpit_leads set emailed_at = now(), updated_at = now()
    where lead_slug = ${slug} and emailed_at is null
  `.catch(() => undefined);
}

// ---------------------------------------------------------------------------
// Desk read + Executive Status Summary
// ---------------------------------------------------------------------------

async function count(sql: Sql, query: Promise<{ n: number }[]>): Promise<number> {
  void sql;
  const rows = await query.catch(() => [] as { n: number }[]);
  return Number(rows[0]?.n ?? 0) || 0;
}

export type CockpitSnapshot = {
  stats: CockpitStats;
  headline: string;
  nextAction: string;
  leads: CockpitLead[];
  filters: { trades: { value: string; count: number }[]; states: { value: string; count: number }[] };
};

export async function readCockpit(request: Request): Promise<CockpitSnapshot> {
  await assertAutopilotDesk(request);
  const sql = await getSql();
  const origin = publicOrigin();
  let rows: CockpitRow[];
  try {
    rows = await readCockpitRows(sql);
  } catch (err) {
    rethrow(err);
  }
  const leads = rows.map((row) => toLead(row, origin));
  const { readRuntimeSettings, readLiveModeReadiness } = await import("./outreach-live-optimizer.server");
  const { TRICKLE_CAMPAIGN_PREFIX } = await import("./outreach-live-optimizer");
  const settings = await readRuntimeSettings(sql);
  const like = `${TRICKLE_CAMPAIGN_PREFIX}%`;
  const today = leads.filter((lead) => lead.batchDate === pacificToday());
  const stats: CockpitStats = {
    live: settings.outreachLiveMode && readLiveModeReadiness().envModeLive,
    dailyCap: effectiveDailyCap(settings.dailyTrickleCap),
    sentToday: await count(sql, sql<{ n: number }>`
      select count(*)::int as n from outreach_queue
      where campaign_id like ${like} and touch_step = 1 and status = 'sent'
        and sent_at >= (date_trunc('day', now() at time zone 'America/Los_Angeles') at time zone 'America/Los_Angeles')
    `),
    queuedPending: await count(sql, sql<{ n: number }>`
      select count(*)::int as n from outreach_queue
      where campaign_id like ${like} and touch_step = 1 and status in ('pending', 'rate_limited')
    `),
    emailsSent7d: await count(sql, sql<{ n: number }>`
      select count(*)::int as n from outreach_interaction_events
      where event_type = 'sent' and channel = 'email' and is_simulated = false and created_at >= now() - interval '7 days'
    `),
    previewsOpened7d: await count(sql, sql<{ n: number }>`
      select count(distinct lead_id)::int as n from outreach_interaction_events
      where event_type = 'clicked_demo' and is_simulated = false and created_at >= now() - interval '7 days'
    `),
    trialsStarted7d: await count(sql, sql<{ n: number }>`
      select count(*)::int as n from outreach_interaction_events
      where event_type = 'unlocked_1_dollar' and is_simulated = false and created_at >= now() - interval '7 days'
    `),
    batchToday: today.length,
    heroesReady: today.filter((lead) => lead.heroStatus === "ready").length,
    approvedWaiting: leads.filter((lead) => lead.approved && !lead.emailedAt).length,
  };
  return {
    stats,
    headline: executiveHeadline(stats),
    nextAction: nextRecommendedAction(stats),
    leads,
    filters: await readFilterOptions(sql),
  };
}

type FilterOption = { value: string; count: number };
let filterCache: { at: number; value: CockpitSnapshot["filters"] } | null = null;
const FILTER_TTL_MS = 15 * 60_000;

/**
 * Trade/state dropdowns. preloaded_leads has ~1.1M rows, so an exact GROUP BY takes 8–10 s.
 * Postgres's own column statistics (pg_stats) give the common values and approximate counts
 * instantly; the exact query is only a fallback when the table has never been analyzed.
 */
async function readFilterOptions(sql: Sql): Promise<CockpitSnapshot["filters"]> {
  if (filterCache && Date.now() - filterCache.at < FILTER_TTL_MS) return filterCache.value;
  const merge = (pairs: { value: string; count: number }[], norm: (v: string) => string): FilterOption[] => {
    const totals = new Map<string, number>();
    for (const { value, count } of pairs) {
      const key = norm(value);
      if (key) totals.set(key, (totals.get(key) ?? 0) + count);
    }
    return [...totals.entries()].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count).slice(0, 25);
  };
  let value: CockpitSnapshot["filters"] = { trades: [], states: [] };
  try {
    const rows = await sql<{ attname: string; vals: string[] | null; freqs: number[] | null; total: number }>`
      select s.attname,
             array_to_json(s.most_common_vals::text::text[]) as vals,
             array_to_json(s.most_common_freqs) as freqs,
             (select greatest(c.reltuples, 0) from pg_class c where c.oid = 'preloaded_leads'::regclass)::float8 as total
      from pg_stats s
      where s.schemaname = current_schema() and s.tablename = 'preloaded_leads' and s.attname in ('niche', 'trade_type', 'state')
    `;
    const pairs = (name: string) => {
      const row = rows.find((r) => r.attname === name);
      const vals = Array.isArray(row?.vals) ? row!.vals : [];
      const freqs = Array.isArray(row?.freqs) ? row!.freqs : [];
      return vals.map((v, i) => ({ value: String(v ?? ""), count: Math.round(Number(freqs[i] ?? 0) * Number(row?.total ?? 0)) }));
    };
    value = {
      trades: merge([...pairs("niche"), ...pairs("trade_type")], (v) => v.trim().toLowerCase()),
      states: merge(pairs("state"), (v) => v.trim().toUpperCase()),
    };
  } catch {
    /* pg_stats unreadable: fall through to the exact query */
  }
  if (!value.trades.length) {
    const trades = await sql<{ value: string; n: number }>`
      select lower(coalesce(nullif(btrim(niche), ''), trade_type, '')) as value, count(*)::int as n
      from preloaded_leads where claimed = false
      group by 1 having lower(coalesce(nullif(btrim(niche), ''), trade_type, '')) <> ''
      order by n desc limit 25
    `.catch(() => [] as { value: string; n: number }[]);
    const states = await sql<{ value: string; n: number }>`
      select upper(btrim(state)) as value, count(*)::int as n
      from preloaded_leads where claimed = false and btrim(coalesce(state, '')) <> ''
      group by 1 order by n desc limit 25
    `.catch(() => [] as { value: string; n: number }[]);
    value = {
      trades: trades.map((t) => ({ value: t.value, count: t.n })),
      states: states.map((s) => ({ value: s.value, count: s.n })),
    };
  }
  if (!value.states.length) {
    // No column stats for state: list distinct values with a loose index scan (<1 s, no counts).
    const states = await sql<{ state: string }>`
      with recursive s as (
        (select state from preloaded_leads where state is not null order by state limit 1)
        union all
        select (select p.state from preloaded_leads p where p.state > s.state order by p.state limit 1) from s where s.state is not null
      )
      select state from s where state is not null
    `.catch(() => [] as { state: string }[]);
    value = { ...value, states: merge(states.map((s) => ({ value: s.state, count: 0 })), (v) => v.trim().toUpperCase()) };
  }
  filterCache = { at: Date.now(), value };
  return value;
}

function pacificToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

// ---------------------------------------------------------------------------
// Approval-gated content drafts (never auto-posted)
// ---------------------------------------------------------------------------

export type ContentDraft = {
  id: string;
  title: string;
  body: string;
  channel: string;
  status: string;
  createdAt: string | null;
  decidedAt: string | null;
};

type DraftRow = { id: string; title: string; body: string; channel: string; status: string; created_at: unknown; decided_at: unknown };

function asDraft(row: DraftRow): ContentDraft {
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    channel: row.channel,
    status: row.status,
    createdAt: iso(row.created_at),
    decidedAt: iso(row.decided_at),
  };
}

export async function listContentDrafts(request: Request): Promise<ContentDraft[]> {
  await assertAutopilotDesk(request);
  const sql = await getSql();
  try {
    const rows = await sql<DraftRow>`
      select id, title, body, channel, status, created_at, decided_at
      from content_drafts
      order by (status = 'pending') desc, created_at desc
      limit 20
    `;
    return rows.map(asDraft);
  } catch (err) {
    rethrow(err);
  }
}

export async function stageContentDrafts(request: Request): Promise<ContentDraft[]> {
  await assertAutopilotDesk(request);
  const sql = await getSql();
  try {
    const existing = await sql<{ title: string; status: string }>`select title, status from content_drafts`;
    const pending = existing.filter((row) => row.status === "pending").length;
    const seeds = pickContentDrafts(existing.map((row) => row.title), pending);
    for (const seed of seeds) {
      await sql`
        insert into content_drafts (id, title, body, channel, status, auto_approve)
        values (${newId("cd")}, ${seed.title}, ${seed.body}, ${seed.channel}, 'pending', false)
      `;
    }
  } catch (err) {
    rethrow(err);
  }
  return listContentDrafts(request);
}

/** The only way a draft leaves "pending": an explicit owner click. Publishing marks it ready to post; nothing is posted automatically. */
export async function decideContentDraft(request: Request, id: string, action: unknown): Promise<ContentDraft> {
  await assertAutopilotDesk(request);
  const decision = parseContentDraftAction(action);
  if (!decision) throw new AutopilotError(400, "Choose Approve & Publish or Reject.");
  const sql = await getSql();
  const rows = await sql<DraftRow>`
    update content_drafts
    set status = ${decision === "publish" ? "published" : "rejected"}, decided_at = now()
    where id = ${id.trim()} and status = 'pending'
    returning id, title, body, channel, status, created_at, decided_at
  `.catch((err: unknown) => rethrow(err));
  if (!rows[0]) throw new AutopilotError(404, "Draft not found or already decided.");
  return asDraft(rows[0]);
}
