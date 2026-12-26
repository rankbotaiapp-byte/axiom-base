import "server-only";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { getSql } from "@/lib/db";
import { AutopilotError, assertAutopilotDesk } from "./autopilot.server";
import { tenantPreviewUrl } from "./preview-link";
import { parseDatasetImages, VISUAL_MODE_CUSTOM, VISUAL_MODE_SAMPLE, VISUAL_STATUS_APPROVED } from "./outreach-desk";
import {
  classifyLeadHeroRoute,
  leadHasStorefront,
  leadHasWebImages,
  parseHeroStatus,
  parseOutreachStatus,
  type HeroStatus,
  type LeadRoutingInput,
  type OutreachStatus,
} from "./lead-hero-routing";
import { leadHasCustomHeroUpgrade, resolveLeadHeroMedia } from "./resolve-lead-hero-media";

export type DatasetBrowserRow = {
  id: string;
  leadSlug: string;
  businessName: string;
  tradeType: string;
  tradeLabel: string;
  contactPhone: string;
  city: string;
  county: string;
  state: string;
  zipCode: string;
  website: string;
  hasWebImages: boolean;
  hasStorefront: boolean;
  heroStatus: HeroStatus | "";
  outreachStatus: OutreachStatus | "";
  customHeroUrl: string;
  customHeroImageUrl: string;
  customHeroMp4Url: string;
  heroOverlayEnabled: boolean;
  heroTier: "default" | "custom_upgraded";
  resolvedHero: {
    tier: "default" | "custom_upgraded";
    source: string;
    stillUrl: string;
    videoUrl: string;
    overlay: boolean;
  };
  heroImageUrl: string;
  heroVideoUrl: string;
  datasetImages: string[];
  shopId: string;
  previewUrl: string;
};

export type DatasetBrowseResult = {
  rows: DatasetBrowserRow[];
  nextCursor: string | null;
  totalApprox: number | null;
};

export type HeroRoutingStats = {
  auto_default_ready: number;
  needs_axiom_recreation: number;
  custom_axiom_uploaded: number;
  unrouted: number;
};

type Sql = Awaited<ReturnType<typeof getSql>>;

function missingColumn(err: unknown, column: string): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return new RegExp(column, "i").test(message) && /does not exist|undefined column/i.test(message);
}

function routingInputFromRow(row: Record<string, unknown>): LeadRoutingInput {
  const hasWebsite = row.has_website;
  const claimed = row.claimed;
  return {
    id: String(row.id ?? ""),
    tradeType: String(row.trade_type ?? ""),
    tradeLabel: String(row.trade_label ?? ""),
    niche: String(row.niche ?? ""),
    datasetImages: row.dataset_images,
    heroImageUrl: String(row.hero_image_url ?? ""),
    heroVideoUrl: String(row.hero_video_url ?? ""),
    customHeroUrl: String(row.custom_hero_url ?? ""),
    customHeroImageUrl: String(row.custom_hero_image_url ?? ""),
    customHeroMp4Url: String(row.custom_hero_mp4_url ?? ""),
    heroOverlayEnabled: row.hero_overlay_enabled !== false,
    website: String(row.website ?? ""),
    hasWebsite: typeof hasWebsite === "boolean" ? hasWebsite : null,
    shopId: String(row.shop_id ?? ""),
    claimed: typeof claimed === "boolean" ? claimed : null,
    visualMode: String(row.visual_mode ?? ""),
    visualStatus: String(row.visual_status ?? ""),
    heroStatus: String(row.hero_status ?? ""),
    outreachStatus: String(row.outreach_status ?? ""),
  };
}

function rowToBrowserItem(row: Record<string, unknown>, origin: string): DatasetBrowserRow {
  const input = routingInputFromRow(row);
  const slug = String(row.lead_slug ?? "");
  const mediaInput = {
    leadSlug: slug,
    niche: input.niche,
    tradeType: input.tradeType,
    tradeLabel: input.tradeLabel,
    businessName: String(row.business_name ?? ""),
    phone: String(row.contact_phone ?? ""),
    visualMode: input.visualMode,
    visualStatus: input.visualStatus,
    heroImageUrl: input.heroImageUrl,
    heroVideoUrl: input.heroVideoUrl,
    customHeroUrl: input.customHeroUrl,
    customHeroImageUrl: input.customHeroImageUrl,
    customHeroMp4Url: input.customHeroMp4Url,
    heroOverlayEnabled: input.heroOverlayEnabled,
    heroStatus: input.heroStatus,
  };
  const resolved = resolveLeadHeroMedia(mediaInput);
  return {
    id: String(row.id ?? ""),
    leadSlug: slug,
    businessName: String(row.business_name ?? ""),
    tradeType: input.tradeType ?? "",
    tradeLabel: input.tradeLabel ?? "",
    contactPhone: String(row.contact_phone ?? ""),
    city: String(row.city ?? ""),
    county: String(row.county ?? ""),
    state: String(row.state ?? ""),
    zipCode: String(row.zip_code ?? ""),
    website: String(input.website ?? ""),
    hasWebImages: leadHasWebImages(input),
    hasStorefront: leadHasStorefront(input),
    heroStatus: parseHeroStatus(row.hero_status),
    outreachStatus: parseOutreachStatus(row.outreach_status),
    customHeroUrl: String(input.customHeroUrl ?? ""),
    customHeroImageUrl: String(input.customHeroImageUrl ?? ""),
    customHeroMp4Url: String(input.customHeroMp4Url ?? ""),
    heroOverlayEnabled: input.heroOverlayEnabled !== false,
    heroTier: leadHasCustomHeroUpgrade(mediaInput) ? "custom_upgraded" : "default",
    resolvedHero: {
      tier: resolved.tier,
      source: resolved.source,
      stillUrl: resolved.stillUrl,
      videoUrl: resolved.videoUrl,
      overlay: resolved.overlay,
    },
    heroImageUrl: String(input.heroImageUrl ?? ""),
    heroVideoUrl: String(row.hero_video_url ?? ""),
    datasetImages: parseDatasetImages(row.dataset_images),
    shopId: String(input.shopId ?? ""),
    previewUrl:
      tenantPreviewUrl(origin, {
        businessName: String(row.business_name ?? ""),
        tradeType: String(input.tradeType ?? ""),
        tradeLabel: String(input.tradeLabel ?? ""),
        county: String(row.county ?? ""),
        city: String(row.city ?? ""),
        phone: String(row.contact_phone ?? ""),
        leadSlug: slug,
        leadId: String(row.id ?? ""),
      }) ?? `${origin.replace(/\/$/, "")}/t/${encodeURIComponent(slug)}`,
  };
}

export async function browsePreloadedLeads(
  request: Request,
  input: {
    niche?: string;
    state?: string;
    city?: string;
    county?: string;
    areaCode?: string;
    q?: string;
    heroStatus?: HeroStatus | "needs_axiom_recreation" | "";
    tab?: "all" | "stock" | "makeover" | "upgraded";
    imageTab?: "has_image" | "no_image" | "";
    heroTier?: "default" | "custom" | "";
    cursor?: string;
    limit?: number;
  },
): Promise<DatasetBrowseResult> {
  await assertAutopilotDesk(request);
  const sql = await getSql();
  const origin = new URL(request.url).origin;
  const limit = Math.min(50, Math.max(1, Math.floor(input.limit ?? 50)));
  const niche = String(input.niche ?? "").trim().slice(0, 40);
  const state = String(input.state ?? "").trim().slice(0, 2);
  const city = String(input.city ?? "").trim().slice(0, 60);
  const county = String(input.county ?? "").trim().slice(0, 60);
  const areaCode = String(input.areaCode ?? "").replace(/\D/g, "").slice(0, 3);
  const q = String(input.q ?? "").trim().slice(0, 80);
  const like = `%${q.replace(/[%_]/g, "")}%`;
  const heroFilter =
    input.tab === "makeover"
      ? "needs_axiom_recreation"
      : input.tab === "stock"
        ? "auto_default_ready"
        : input.tab === "upgraded"
          ? "custom_axiom_uploaded"
          : input.heroStatus
            ? input.heroStatus
            : "";
  const cursor = String(input.cursor ?? "").trim();
  const imageTab = input.imageTab === "has_image" || input.imageTab === "no_image" ? input.imageTab : "";
  const heroTier = input.heroTier === "default" || input.heroTier === "custom" ? input.heroTier : "";

  try {
    const rows = await sql<Record<string, unknown>>`
      select
        id, lead_slug, business_name, trade_type, coalesce(trade_label, '') as trade_label,
        contact_phone, city, county, state, zip_code, website, coalesce(has_website, false) as has_website,
        shop_id, claimed, dataset_images, hero_image_url, hero_video_url, coalesce(custom_hero_url, '') as custom_hero_url,
        coalesce(custom_hero_image_url, '') as custom_hero_image_url,
        coalesce(custom_hero_mp4_url, '') as custom_hero_mp4_url,
        coalesce(hero_overlay_enabled, true) as hero_overlay_enabled,
        coalesce(visual_mode, '') as visual_mode, coalesce(visual_status, '') as visual_status,
        coalesce(hero_status, '') as hero_status, coalesce(outreach_status, '') as outreach_status,
        coalesce(niche, '') as niche
      from preloaded_leads
      where (${niche} = '' or niche = ${niche} or trade_type = ${niche} or trade_label ilike ${niche})
        and (${state} = '' or upper(state) = upper(${state}))
        and (${city} = '' or city ilike ${city})
        and (${county} = '' or county ilike ${county})
        and (${areaCode} = '' or left(regexp_replace(contact_phone, '\D', '', 'g'), 3) = ${areaCode})
        and (${q} = '' or business_name ilike ${like} or lead_slug ilike ${like} or city ilike ${like})
        and (${heroFilter} = '' or hero_status = ${heroFilter})
        and (
          ${imageTab} = ''
          or (
            ${imageTab} = 'has_image'
            and (
              hero_status in ('needs_axiom_recreation', 'custom_axiom_uploaded')
              or coalesce(hero_image_url, '') <> ''
              or coalesce(custom_hero_url, '') <> ''
              or (dataset_images is not null and dataset_images::text not in ('[]', 'null', ''))
            )
          )
          or (${imageTab} = 'no_image' and hero_status = 'auto_default_ready')
        )
        and (
          ${heroTier} = ''
          or (
            ${heroTier} = 'custom'
            and (
              hero_status = 'custom_axiom_uploaded'
              or btrim(coalesce(custom_hero_image_url, '')) <> ''
              or btrim(coalesce(custom_hero_mp4_url, '')) <> ''
              or btrim(coalesce(custom_hero_url, '')) <> ''
            )
          )
          or (
            ${heroTier} = 'default'
            and hero_status is distinct from 'custom_axiom_uploaded'
            and btrim(coalesce(custom_hero_image_url, '')) = ''
            and btrim(coalesce(custom_hero_mp4_url, '')) = ''
            and btrim(coalesce(custom_hero_url, '')) = ''
          )
        )
        and (${cursor} = '' or id > ${cursor})
      order by id asc
      limit ${limit + 1}
    `;
    const slice = rows.slice(0, limit);
    const nextCursor = rows.length > limit ? String(slice[slice.length - 1]?.id ?? "") : null;
    return {
      rows: slice.map((row) => rowToBrowserItem(row, origin)),
      nextCursor,
      totalApprox: null,
    };
  } catch (err) {
    if (missingColumn(err, "custom_hero_image_url") || missingColumn(err, "hero_overlay_enabled")) {
      throw new AutopilotError(409, "Run migration 0133_lead_hero_media_columns before hero tier filters.");
    }
    if (!missingColumn(err, "hero_status")) throw err;
    throw new AutopilotError(409, "Run migration 0124_lead_hero_routing before using the dataset browser.");
  }
}

export type HeroRoutingNicheRow = {
  niche: string;
  auto_default_ready: number;
  needs_axiom_recreation: number;
  custom_axiom_uploaded: number;
};

export async function heroRoutingStatsByNiche(request: Request): Promise<HeroRoutingNicheRow[]> {
  await assertAutopilotDesk(request);
  const sql = await getSql();
  try {
    const rows = await sql<{ niche: string; hero_status: string; n: number }>`
      select
        coalesce(nullif(btrim(niche), ''), nullif(btrim(trade_type), ''), 'unknown') as niche,
        coalesce(nullif(hero_status, ''), 'unrouted') as hero_status,
        count(*)::int as n
      from preloaded_leads
      group by 1, 2
      order by 1 asc
    `;
    const map = new Map<string, HeroRoutingNicheRow>();
    for (const row of rows) {
      const niche = row.niche;
      const bucket =
        map.get(niche) ??
        { niche, auto_default_ready: 0, needs_axiom_recreation: 0, custom_axiom_uploaded: 0 };
      if (row.hero_status === "auto_default_ready") bucket.auto_default_ready = row.n;
      else if (row.hero_status === "needs_axiom_recreation") bucket.needs_axiom_recreation = row.n;
      else if (row.hero_status === "custom_axiom_uploaded") bucket.custom_axiom_uploaded = row.n;
      map.set(niche, bucket);
    }
    return [...map.values()];
  } catch (err) {
    if (missingColumn(err, "hero_status")) return [];
    throw err;
  }
}

export async function heroRoutingStats(request: Request): Promise<HeroRoutingStats> {
  await assertAutopilotDesk(request);
  const sql = await getSql();
  try {
    const rows = await sql<{ hero_status: string; n: number }>`
      select coalesce(nullif(hero_status, ''), 'unrouted') as hero_status, count(*)::int as n
      from preloaded_leads
      group by 1
    `;
    const stats: HeroRoutingStats = {
      auto_default_ready: 0,
      needs_axiom_recreation: 0,
      custom_axiom_uploaded: 0,
      unrouted: 0,
    };
    for (const row of rows) {
      const k = row.hero_status as keyof HeroRoutingStats;
      if (k in stats) stats[k] = row.n;
      else stats.unrouted += row.n;
    }
    return stats;
  } catch (err) {
    if (missingColumn(err, "hero_status")) {
      return { auto_default_ready: 0, needs_axiom_recreation: 0, custom_axiom_uploaded: 0, unrouted: 0 };
    }
    throw err;
  }
}

export async function backfillLeadHeroRouting(
  request: Request,
  input: { limit?: number; niche?: string; onlyUnrouted?: boolean } = {},
): Promise<HeroRoutingStats & { updated: number }> {
  await assertAutopilotDesk(request);
  const sql = await getSql();
  const limit = Math.min(5000, Math.max(1, Math.floor(input.limit ?? 500)));
  const niche = String(input.niche ?? "").trim();
  const onlyUnrouted = input.onlyUnrouted !== false;

  let rows: Record<string, unknown>[];
  try {
    rows = await sql<Record<string, unknown>>`
      select
        id, trade_type, trade_label, niche, dataset_images, hero_image_url, hero_video_url,
        custom_hero_url, website, has_website, shop_id, claimed, visual_mode, visual_status,
        coalesce(hero_status, '') as hero_status, coalesce(outreach_status, '') as outreach_status
      from preloaded_leads
      where (${niche} = '' or niche = ${niche} or trade_type = ${niche})
        and (${onlyUnrouted} = false or coalesce(hero_status, '') = '')
      order by id asc
      limit ${limit}
    `;
  } catch (err) {
    if (missingColumn(err, "hero_status")) {
      throw new AutopilotError(409, "Run migration 0124_lead_hero_routing before backfill.");
    }
    throw err;
  }

  let updated = 0;
  for (const row of rows) {
    const route = classifyLeadHeroRoute(routingInputFromRow(row));
    if (route.path === "custom") continue;
    try {
      const existingVideo = String(row.hero_video_url ?? "").trim();
      const nextVideo =
        route.path === "A" && !existingVideo ? route.defaultVideoUrl : existingVideo;
      await sql`
        update preloaded_leads
        set hero_status = ${route.heroStatus},
            outreach_status = ${route.outreachStatus},
            hero_video_url = ${nextVideo},
            visual_mode = ${route.path === "A" ? VISUAL_MODE_SAMPLE : String(row.visual_mode ?? VISUAL_MODE_SAMPLE)},
            visual_status = ${route.path === "A" ? "unverified" : String(row.visual_status ?? "unverified")},
            hero_routed_at = now()
        where id = ${String(row.id)}
      `;
      updated += 1;
    } catch (err) {
      if (!missingColumn(err, "hero_status")) throw err;
    }
  }

  const stats = await heroRoutingStats(request);
  return { ...stats, updated };
}

function decodeDataUrl(dataUrl: string): { bytes: Uint8Array; ext: string } {
  const m = /^data:([^;]+);base64,(.+)$/i.exec(dataUrl.trim());
  if (!m) throw new AutopilotError(400, "Upload must be a base64 data URL.");
  const mime = m[1]!.toLowerCase();
  const bytes = Uint8Array.from(Buffer.from(m[2]!, "base64"));
  const ext =
    mime.includes("mp4") || mime.includes("webm")
      ? ".mp4"
      : mime.includes("png")
        ? ".png"
        : mime.includes("webp")
          ? ".webp"
          : ".jpg";
  return { bytes, ext };
}

function saveCustomHeroFile(leadId: string, fileName: string, bytes: Uint8Array): string {
  const safeId = leadId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 80);
  const rel = join("media", "custom-heroes", safeId, fileName.replace(/\\/g, "/"));
  const dest = join(process.cwd(), "public", rel);
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, bytes);
  return `/${rel.replace(/\\/g, "/")}`;
}

export async function uploadAxiomCustomHero(
  request: Request,
  input: { leadId: string; dataUrl: string; fileName?: string },
): Promise<DatasetBrowserRow> {
  await assertAutopilotDesk(request);
  const leadId = String(input.leadId ?? "").trim();
  if (!leadId) throw new AutopilotError(400, "Missing lead id.");
  const { bytes, ext } = decodeDataUrl(String(input.dataUrl ?? ""));
  const base = (input.fileName || `hero${ext}`).replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80);
  const name = base.includes(".") ? base : `${base}${ext}`;
  const publicUrl = saveCustomHeroFile(leadId, name, bytes);
  const isVideo = /\.(mp4|webm)$/i.test(name);

  const sql = await getSql();
  try {
    await sql`
      update preloaded_leads
      set custom_hero_url = ${publicUrl},
          custom_hero_image_url = case when ${isVideo} then custom_hero_image_url else ${publicUrl} end,
          custom_hero_mp4_url = case when ${isVideo} then ${publicUrl} else custom_hero_mp4_url end,
          hero_image_url = case when ${isVideo} then hero_image_url else ${publicUrl} end,
          hero_video_url = case when ${isVideo} then ${publicUrl} else hero_video_url end,
          hero_status = ${"custom_axiom_uploaded"},
          outreach_status = ${"ready_to_fire"},
          visual_mode = ${VISUAL_MODE_CUSTOM},
          visual_status = ${VISUAL_STATUS_APPROVED},
          hero_overlay_enabled = true,
          hero_routed_at = now()
      where id = ${leadId} or lead_slug = ${leadId}
    `;
  } catch (err) {
    if (missingColumn(err, "custom_hero_url")) {
      throw new AutopilotError(409, "Run migration 0124_lead_hero_routing before custom hero uploads.");
    }
    throw err;
  }

  return fetchBrowserRowByLeadId(request, leadId);
}

async function fetchBrowserRowByLeadId(request: Request, leadId: string): Promise<DatasetBrowserRow> {
  const origin = new URL(request.url).origin;
  const sql = await getSql();
  const rows = await sql<Record<string, unknown>>`
    select
      id, lead_slug, business_name, trade_type, coalesce(trade_label, '') as trade_label,
      contact_phone, city, county, state, zip_code, website, coalesce(has_website, false) as has_website,
      shop_id, claimed, dataset_images, hero_image_url, hero_video_url, coalesce(custom_hero_url, '') as custom_hero_url,
      coalesce(custom_hero_image_url, '') as custom_hero_image_url,
      coalesce(custom_hero_mp4_url, '') as custom_hero_mp4_url,
      coalesce(hero_overlay_enabled, true) as hero_overlay_enabled,
      coalesce(visual_mode, '') as visual_mode, coalesce(visual_status, '') as visual_status,
      coalesce(hero_status, '') as hero_status, coalesce(outreach_status, '') as outreach_status,
      coalesce(niche, '') as niche
    from preloaded_leads
    where id = ${leadId} or lead_slug = ${leadId}
    limit 1
  `;
  const row = rows[0];
  if (!row) throw new AutopilotError(404, "Lead not found.");
  return rowToBrowserItem(row, origin);
}

export async function resetLeadHeroToDefault(
  request: Request,
  input: { leadId: string },
): Promise<DatasetBrowserRow> {
  await assertAutopilotDesk(request);
  const leadId = String(input.leadId ?? "").trim();
  if (!leadId) throw new AutopilotError(400, "Missing lead id.");
  const sql = await getSql();
  try {
    await sql`
      update preloaded_leads
      set custom_hero_url = '',
          custom_hero_image_url = null,
          custom_hero_mp4_url = null,
          hero_overlay_enabled = true,
          hero_status = ${"auto_default_ready"},
          visual_mode = ${VISUAL_MODE_SAMPLE},
          visual_status = ${VISUAL_STATUS_APPROVED},
          hero_routed_at = now()
      where id = ${leadId} or lead_slug = ${leadId}
    `;
  } catch (err) {
    if (missingColumn(err, "custom_hero_image_url")) {
      throw new AutopilotError(409, "Run migration 0133_lead_hero_media_columns.");
    }
    throw err;
  }
  return fetchBrowserRowByLeadId(request, leadId);
}

export async function updateLeadHeroOverlay(
  request: Request,
  input: { leadId: string; enabled: boolean },
): Promise<DatasetBrowserRow> {
  await assertAutopilotDesk(request);
  const leadId = String(input.leadId ?? "").trim();
  if (!leadId) throw new AutopilotError(400, "Missing lead id.");
  const sql = await getSql();
  try {
    await sql`
      update preloaded_leads
      set hero_overlay_enabled = ${input.enabled !== false}
      where id = ${leadId} or lead_slug = ${leadId}
    `;
  } catch (err) {
    if (missingColumn(err, "hero_overlay_enabled")) {
      throw new AutopilotError(409, "Run migration 0133_lead_hero_media_columns.");
    }
    throw err;
  }
  return fetchBrowserRowByLeadId(request, leadId);
}

export async function assignLeadHeroFromUrls(
  request: Request,
  input: { leadId: string; imageUrl: string; mp4Url?: string },
): Promise<DatasetBrowserRow> {
  await assertAutopilotDesk(request);
  const leadId = String(input.leadId ?? "").trim();
  const imageUrl = String(input.imageUrl ?? "").trim();
  const mp4Url = String(input.mp4Url ?? "").trim();
  if (!leadId || !imageUrl) throw new AutopilotError(400, "Lead id and image URL required.");
  const sql = await getSql();
  const legacy = mp4Url || imageUrl;
  try {
    await sql`
      update preloaded_leads
      set custom_hero_image_url = ${imageUrl},
          custom_hero_mp4_url = ${mp4Url || null},
          custom_hero_url = ${legacy},
          hero_image_url = ${imageUrl},
          hero_video_url = case when ${mp4Url} <> '' then ${mp4Url} else hero_video_url end,
          hero_status = ${"custom_axiom_uploaded"},
          outreach_status = ${"ready_to_fire"},
          visual_mode = ${VISUAL_MODE_CUSTOM},
          visual_status = ${VISUAL_STATUS_APPROVED},
          hero_overlay_enabled = true,
          hero_routed_at = now()
      where id = ${leadId} or lead_slug = ${leadId}
    `;
  } catch (err) {
    if (missingColumn(err, "custom_hero_image_url")) {
      throw new AutopilotError(409, "Run migration 0133_lead_hero_media_columns.");
    }
    throw err;
  }
  return fetchBrowserRowByLeadId(request, leadId);
}