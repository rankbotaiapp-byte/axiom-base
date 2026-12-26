import "server-only";
import { createOpenAI } from "@ai-sdk/openai";
import { generateObject } from "ai";
import { z } from "zod";
import { getSql } from "@/lib/db";
import { env } from "@/lib/env.server";
import { generateAxiomUpgradeHero, hostLeadPhotoDataUrl } from "./ai-client";
import { axiomUpgradePrompt, extractImageCandidates, isPublicWebUrl, isValidLeadEmail, normalizeWebsite } from "./daily-cockpit";
import { fetchPublicHtml } from "./daily-cockpit.server";
import { parseDatasetImages, VISUAL_MODE_CUSTOM, VISUAL_STATUS_APPROVED } from "./outreach-desk";
import {
  assessPhotoQuality,
  DEFAULT_PLUMBER_HERO_ANIM,
  ENRICH_MAX_CANDIDATES,
  orderPhotoCandidates,
  parseEnrichLimit,
  parseEnrichSlug,
  PHOTO_QUALITY,
  placeNameMatches,
  plumberEmailHeroUrl,
  rankPlacesPhotos,
  type EnrichmentStatus,
  type HeroMode,
  type PhotoMetrics,
  type PlacesPhoto,
} from "./plumber-enrichment";
import {
  parsePhotoSubject,
  photoSubjectPrompt,
  runPhotoEnrichment,
  stockUrlPenalty,
  VISION_TIMEOUT_MS,
  type PhotoSource,
  type PhotoSubject,
  type SubjectClassification,
  type SubjectSource,
} from "./plumber-photo-subject";
import { withAxiomVisualLock } from "./visual-design";

type Sql = Awaited<ReturnType<typeof getSql>>;

const USER_AGENT = "Mozilla/5.0 (compatible; AxiomPreview/1.0)";
/** Vercel maxDuration is 300s; stop starting new leads well before it. */
const DEFAULT_RUN_BUDGET_MS = 240_000;
/** A lead leased by a run that died is retried after this long. */
const LEASE_MINUTES = 20;
const MIGRATION_MESSAGE = "Run migration 0138_plumber_enrichment first.";

export class EnrichmentError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function missingColumn(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return /does not exist|undefined column|undefined_column/i.test(message);
}

type LeadRow = {
  id: string;
  lead_slug: string;
  business_name: string;
  city: string;
  state: string;
  website: string;
  dataset_images: unknown;
  contact_email: string;
};

export type EnrichLeadResult = {
  leadSlug: string;
  businessName: string;
  status: EnrichmentStatus;
  heroMode: HeroMode;
  photoSource: PhotoSource | "";
  sourceImageUrl: string;
  upgradedHeroUrl: string;
  /** Subject verdict; null when no photo was checked or vision was skipped/failed. */
  photoSubject: PhotoSubject | null;
  subjectSource: SubjectSource;
  detail: string;
};

export type EnrichRunResult = {
  dryRun: boolean;
  requested: number;
  picked: number;
  enriched: number;
  fallback: number;
  failed: number;
  /** Selected but not started before the run budget ran out; they stay pending. */
  deferred: number;
  results: EnrichLeadResult[];
};

// ---------------------------------------------------------------------------
// Photo discovery + quality gate
// ---------------------------------------------------------------------------

async function downloadPhoto(start: string): Promise<{ bytes: Uint8Array; mime: string } | { error: string }> {
  let url = start;
  for (let hop = 0; hop < 4; hop += 1) {
    if (!isPublicWebUrl(url)) return { error: "not a public URL" };
    const res = await fetch(url, {
      redirect: "manual",
      headers: { "user-agent": USER_AGENT, accept: "image/*" },
      signal: AbortSignal.timeout(10_000),
    }).catch(() => null);
    if (!res) return { error: "download failed" };
    if (res.status >= 300 && res.status < 400) {
      const next = res.headers.get("location");
      if (!next) return { error: "bad redirect" };
      url = new URL(next, url).toString();
      continue;
    }
    if (!res.ok) return { error: `HTTP ${res.status}` };
    if (Number(res.headers.get("content-length") || 0) > PHOTO_QUALITY.maxBytes) return { error: "file over 12 MB" };
    const mime = (res.headers.get("content-type") || "").split(";")[0]?.trim().toLowerCase() ?? "";
    return { bytes: new Uint8Array(await res.arrayBuffer()), mime };
  }
  return { error: "too many redirects" };
}

async function measurePhoto(bytes: Uint8Array, declaredMime: string): Promise<PhotoMetrics | null> {
  const sharp = (await import("sharp")).default;
  try {
    const meta = await sharp(bytes, { failOn: "none" }).metadata();
    const rotated = (meta.orientation ?? 1) >= 5;
    const width = (rotated ? meta.height : meta.width) ?? 0;
    const height = (rotated ? meta.width : meta.height) ?? 0;
    // Trust the decoded format over the server's content-type header.
    const mime =
      meta.format === "jpeg" ? "image/jpeg" : meta.format === "png" ? "image/png" : meta.format === "webp" ? "image/webp" : declaredMime;
    const opaque = meta.hasAlpha ? (await sharp(bytes, { failOn: "none" }).stats()).isOpaque : true;
    const grey = await sharp(bytes, { failOn: "none" }).rotate().resize({ width: 800, withoutEnlargement: true }).greyscale().stats();
    return { width, height, bytes: bytes.byteLength, mime, entropy: grey.entropy, sharpness: grey.sharpness, opaque };
  } catch {
    return null;
  }
}

type PickedPhoto = { url: string; bytes: Uint8Array; mime: string; source: PhotoSource };
type StockSkip = { url: string; source: PhotoSource; reason: string };

/** First candidate that is not obvious stock by URL (never downloaded) and passes the sharp gate. */
async function firstUsablePhoto(
  candidates: Array<{ url: string; source: PhotoSource }>,
): Promise<{ photo: PickedPhoto | null; lastReason: string; stockSkipped: StockSkip | null }> {
  let lastReason = "";
  let stockSkipped: StockSkip | null = null;
  for (const candidate of candidates) {
    const penalty = stockUrlPenalty(candidate.url);
    if (penalty) {
      stockSkipped ??= { url: candidate.url, source: candidate.source, reason: penalty };
      continue;
    }
    const file = await downloadPhoto(candidate.url);
    if ("error" in file) {
      lastReason = file.error;
      continue;
    }
    const metrics = await measurePhoto(file.bytes, file.mime);
    if (!metrics) {
      lastReason = "not a readable image";
      continue;
    }
    const verdict = assessPhotoQuality(metrics);
    if (!verdict.ok) {
      lastReason = verdict.reason;
      continue;
    }
    return { photo: { url: candidate.url, bytes: file.bytes, mime: metrics.mime, source: candidate.source }, lastReason: "", stockSkipped };
  }
  return { photo: null, lastReason, stockSkipped };
}

async function websitePhotoUrls(website: string): Promise<string[]> {
  const site = normalizeWebsite(website);
  if (!site) return [];
  const page = await fetchPublicHtml(site);
  return page ? extractImageCandidates(page.html, page.url, ENRICH_MAX_CANDIDATES) : [];
}

const PLACES_SEARCH_URL = "https://places.googleapis.com/v1/places:searchText";

/** Photos of the matching Google Business Profile (Places API New). Empty when no confident match. */
async function placesPhotoUrls(key: string, lead: LeadRow): Promise<string[]> {
  const textQuery = [lead.business_name, "plumber", lead.city, lead.state].filter((part) => part.trim()).join(" ");
  const res = await fetch(PLACES_SEARCH_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "X-Goog-Api-Key": key,
      "X-Goog-FieldMask": "places.displayName,places.photos",
    },
    body: JSON.stringify({ textQuery, maxResultCount: 1 }),
    signal: AbortSignal.timeout(8_000),
  }).catch(() => null);
  if (!res?.ok) return [];
  const data = (await res.json().catch(() => ({}))) as {
    places?: Array<{ displayName?: { text?: string }; photos?: PlacesPhoto[] }>;
  };
  const place = data.places?.[0];
  if (!place || !placeNameMatches(lead.business_name, place.displayName?.text ?? "")) return [];
  const urls: string[] = [];
  for (const photo of rankPlacesPhotos(place.photos)) {
    if (!/^places\/[\w-]+\/photos\/[\w-]+$/.test(photo.name)) continue;
    const media = await fetch(`https://places.googleapis.com/v1/${photo.name}/media?maxWidthPx=1600&skipHttpRedirect=true`, {
      headers: { "X-Goog-Api-Key": key },
      signal: AbortSignal.timeout(8_000),
    }).catch(() => null);
    if (!media?.ok) continue;
    const body = (await media.json().catch(() => ({}))) as { photoUri?: string };
    if (body.photoUri && /^https:\/\//i.test(body.photoUri)) urls.push(body.photoUri);
  }
  return urls;
}

async function findLeadPhoto(lead: LeadRow): Promise<{ photo: PickedPhoto | null; reason: string; stockSkipped: StockSkip | null }> {
  const dataset = parseDatasetImages(lead.dataset_images);
  const website = await websitePhotoUrls(lead.website);
  const ordered = orderPhotoCandidates({ dataset, website });
  const local = await firstUsablePhoto(
    ordered.map((url) => ({ url, source: dataset.includes(url) ? ("dataset" as const) : ("website" as const) })),
  );
  if (local.photo) return { photo: local.photo, reason: "", stockSkipped: null };
  let lastReason = local.lastReason;
  let stockSkipped = local.stockSkipped;
  const placesKey = env("GOOGLE_PLACES_API_KEY");
  if (placesKey) {
    const places = await placesPhotoUrls(placesKey, lead);
    const remote = await firstUsablePhoto(places.map((url) => ({ url, source: "places" as const })));
    if (remote.photo) return { photo: remote.photo, reason: "", stockSkipped: null };
    lastReason = remote.lastReason || lastReason;
    stockSkipped ??= remote.stockSkipped;
  }
  if (!ordered.length && !placesKey) {
    return { photo: null, reason: "no website or dataset photo (Places search not configured)", stockSkipped: null };
  }
  return { photo: null, reason: lastReason ? `no usable photo: ${lastReason}` : "no usable photo found", stockSkipped };
}

// ---------------------------------------------------------------------------
// Batch
// ---------------------------------------------------------------------------

async function selectPendingPlumbers(sql: Sql, limit: number, slug = ""): Promise<LeadRow[]> {
  try {
    const rows = await sql<LeadRow>`
      select l.id, l.lead_slug, l.business_name,
             coalesce(l.city, '') as city, coalesce(l.state, '') as state,
             coalesce(l.website, '') as website, l.dataset_images,
             coalesce(l.contact_email, '') as contact_email
      from preloaded_leads l
      where l.enrichment_status = 'pending'
        and (l.enrichment_started_at is null or l.enrichment_started_at < now() - make_interval(mins => ${LEASE_MINUTES}))
        and lower(coalesce(l.niche, '') || ' ' || coalesce(l.trade_type, '')) like '%plumb%'
        and l.claimed = false
        and coalesce(l.active, true) = true
        and btrim(coalesce(l.lead_slug, '')) <> ''
        and (${slug} = '' or l.lead_slug = ${slug})
        and coalesce(l.contact_email, '') like '%_@_%._%'
        and coalesce(l.outreach_status, '') not in ('sent', 'replied', 'suppressed')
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
      limit ${limit * 2}
    `;
    return rows.filter((row) => isValidLeadEmail(row.contact_email)).slice(0, limit);
  } catch (err) {
    if (missingColumn(err)) throw new EnrichmentError(503, MIGRATION_MESSAGE);
    throw err;
  }
}

/** Claim one lead so overlapping runs never pay Replicate twice for it. */
async function leaseLead(sql: Sql, id: string): Promise<boolean> {
  const rows = await sql<{ id: string }>`
    update preloaded_leads set enrichment_started_at = now()
    where id = ${id} and enrichment_status = 'pending'
      and (enrichment_started_at is null or enrichment_started_at < now() - make_interval(mins => ${LEASE_MINUTES}))
    returning id
  `;
  return Boolean(rows[0]);
}

async function saveEnriched(sql: Sql, lead: LeadRow, result: EnrichLeadResult): Promise<void> {
  await sql`
    update preloaded_leads
    set source_image_url = ${result.sourceImageUrl},
        upgraded_hero_url = ${result.upgradedHeroUrl},
        hero_anim_url = '',
        hero_mode = 'custom',
        enrichment_status = 'enriched',
        enrichment_detail = ${result.detail.slice(0, 400)},
        enriched_at = now(),
        custom_hero_image_url = ${result.upgradedHeroUrl},
        custom_hero_url = ${result.upgradedHeroUrl},
        hero_image_url = ${result.upgradedHeroUrl},
        hero_status = ${"custom_axiom_uploaded"},
        visual_mode = ${VISUAL_MODE_CUSTOM},
        visual_status = ${VISUAL_STATUS_APPROVED},
        hero_overlay_enabled = true,
        hero_routed_at = now()
    where id = ${lead.id}
  `;
  await sql`
    insert into cockpit_leads (lead_slug, source_url, source_kind, hero_url, hero_status, hero_detail)
    values (
      ${lead.lead_slug}, ${result.sourceImageUrl}, ${result.photoSource === "dataset" ? "dataset" : "web"},
      ${result.upgradedHeroUrl}, ${"ready"}, ${""}
    )
    on conflict (lead_slug) do update set
      source_url = excluded.source_url,
      source_kind = excluded.source_kind,
      hero_url = excluded.hero_url,
      hero_status = excluded.hero_status,
      hero_detail = '',
      updated_at = now()
    where cockpit_leads.emailed_at is null
  `.catch((err: unknown) => {
    console.warn("[enrich-plumbers] cockpit row not added", err instanceof Error ? err.message.slice(0, 160) : err);
  });
}

async function saveDefault(sql: Sql, lead: LeadRow, result: EnrichLeadResult): Promise<void> {
  await sql`
    update preloaded_leads
    set source_image_url = ${result.sourceImageUrl},
        upgraded_hero_url = '',
        hero_anim_url = ${DEFAULT_PLUMBER_HERO_ANIM},
        hero_mode = 'default',
        enrichment_status = ${result.status},
        enrichment_detail = ${result.detail.slice(0, 400)},
        enriched_at = now()
    where id = ${lead.id}
  `;
}

const DEFAULT_VISION_MODEL = "grok-4.5";

/** xAI vision verdict on a quality-passing photo (server key only; downscaled before upload). */
async function classifyPhotoSubject(photo: PickedPhoto, businessName: string): Promise<SubjectClassification> {
  const apiKey = env("XAI_API_KEY");
  if (!apiKey) throw new Error("XAI_API_KEY is not set");
  const sharp = (await import("sharp")).default;
  const preview = await sharp(photo.bytes, { failOn: "none" })
    .rotate()
    .resize({ width: 1024, withoutEnlargement: true })
    .jpeg({ quality: 80 })
    .toBuffer();
  const xai = createOpenAI({ apiKey, baseURL: "https://api.x.ai/v1", name: "xai" });
  const { object } = await generateObject({
    model: xai.chat(env("XAI_VISION_MODEL") || DEFAULT_VISION_MODEL),
    schema: z.object({ subject: z.string(), reason: z.string() }),
    maxRetries: 1,
    abortSignal: AbortSignal.timeout(VISION_TIMEOUT_MS),
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: photoSubjectPrompt(businessName) },
          { type: "image", image: `data:image/jpeg;base64,${preview.toString("base64")}` },
        ],
      },
    ],
  });
  const subject = parsePhotoSubject(object.subject);
  if (!subject) throw new Error(`unrecognized subject "${String(object.subject).slice(0, 40)}"`);
  return { subject, reason: object.reason };
}

async function upgradePhoto(lead: LeadRow, photo: PickedPhoto): Promise<{ sourceImageUrl: string; upgradedHeroUrl: string }> {
  const hosted = await hostLeadPhotoDataUrl(lead.lead_slug, `data:${photo.mime};base64,${Buffer.from(photo.bytes).toString("base64")}`);
  const prompt = withAxiomVisualLock(axiomUpgradePrompt({ businessName: lead.business_name, niche: "plumbing" }));
  const { imageUrl } = await generateAxiomUpgradeHero({ leadSlug: lead.lead_slug, sourceImageUrl: hosted, prompt });
  return { sourceImageUrl: hosted, upgradedHeroUrl: imageUrl };
}

async function enrichOne(sql: Sql, lead: LeadRow, dryRun: boolean): Promise<EnrichLeadResult> {
  const { photo, reason, stockSkipped } = await findLeadPhoto(lead);
  const outcome = await runPhotoEnrichment(
    { photo, noPhotoReason: reason, stockSkipped, dryRun },
    {
      classify: (picked) => classifyPhotoSubject(picked, lead.business_name),
      upgrade: (picked) => upgradePhoto(lead, picked),
    },
  );
  const result: EnrichLeadResult = { leadSlug: lead.lead_slug, businessName: lead.business_name, ...outcome };
  if (dryRun) return result;
  if (result.status === "enriched") await saveEnriched(sql, lead, result);
  else await saveDefault(sql, lead, result);
  return result;
}

/**
 * Daily pre-send enrichment for the next N pending plumbing leads. A usable photo that the
 * vision check calls a truck, storefront, team or jobsite shot is upgraded on Replicate
 * (server env keys only), stored in Supabase, set as the lead's
 * custom hero and staged in the Daily Cockpit with the hero ready. Everything else
 * falls back to the default plumber hero. Approval and sending stay manual.
 */
export async function enrichPendingPlumbers(input: { limit?: unknown; dryRun?: boolean; budgetMs?: number; slug?: unknown } = {}): Promise<EnrichRunResult> {
  const dryRun = input.dryRun === true;
  const requested = parseEnrichLimit(input.limit);
  const slug = parseEnrichSlug(input.slug);
  if (!dryRun) {
    const missing = [
      env("REPLICATE_API_TOKEN") ? "" : "REPLICATE_API_TOKEN",
      env("XAI_API_KEY") ? "" : "XAI_API_KEY",
      env("SUPABASE_URL") || env("NEXT_PUBLIC_SUPABASE_URL") ? "" : "SUPABASE_URL",
      env("SUPABASE_SERVICE_ROLE_KEY") || env("SUPABASE_SERVICE_KEY") ? "" : "SUPABASE_SERVICE_ROLE_KEY",
    ].filter(Boolean);
    if (missing.length) throw new EnrichmentError(412, `Enrichment needs ${missing.join(", ")}`);
  }
  const sql = await getSql();
  const leads = await selectPendingPlumbers(sql, requested, slug);
  const deadline = Date.now() + (input.budgetMs ?? DEFAULT_RUN_BUDGET_MS);
  const summary: EnrichRunResult = { dryRun, requested, picked: leads.length, enriched: 0, fallback: 0, failed: 0, deferred: 0, results: [] };
  for (const lead of leads) {
    if (Date.now() > deadline) {
      summary.deferred += 1;
      continue;
    }
    if (!dryRun && !(await leaseLead(sql, lead.id))) continue;
    const result = await enrichOne(sql, lead, dryRun);
    summary.results.push(result);
    summary[result.status === "enriched" ? "enriched" : result.status === "failed" ? "failed" : "fallback"] += 1;
  }
  return summary;
}

/** Hero still for a plumbing outreach email: the upgraded hero for `custom` leads, else the default. */
export async function plumberEmailHero(sql: Sql, leadSlug: string, origin: string): Promise<{ mode: HeroMode; url: string }> {
  const slug = leadSlug.trim();
  let row: { hero_mode: string; upgraded_hero_url: string } | undefined;
  if (slug) {
    row = (
      await sql<{ hero_mode: string; upgraded_hero_url: string }>`
        select hero_mode, upgraded_hero_url from preloaded_leads where lead_slug = ${slug} limit 1
      `.catch(() => [] as { hero_mode: string; upgraded_hero_url: string }[])
    )[0];
  }
  return plumberEmailHeroUrl({ heroMode: row?.hero_mode, upgradedHeroUrl: row?.upgraded_hero_url, origin });
}
