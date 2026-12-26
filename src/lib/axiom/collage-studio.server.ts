import { getSql } from "@/lib/db";
import { env } from "@/lib/env.server";
import { newId } from "@/lib/utils";
import { shopCity } from "./avatar";
import { buildAreaStatusBrief } from "./area-intelligence.server";
import { parseUsStateFromAddress } from "./area-intelligence.ts";
import { axiomBrandFunnelUrl } from "./axiom-brand-autopilot.ts";
import {
  appendFunnelLinkToCaption,
  collageFunnelUrl,
  collageServiceHintFromTile,
  collagePostHash,
  collageSheetsInLibrary,
  type CollageFunnelTarget,
} from "./collage-studio.ts";
import { mintApprovalToken } from "./demand-radar-crypto.server.ts";
import {
  normalizeDemandNiche,
  stageWeeklyPosts,
  zipFromAddress,
  type StagedWeeklyPost,
} from "./demand-radar.ts";
import { resolvePublicAppOrigin } from "./public-app-url.ts";
import { recentTileIdsFromUrls } from "./sheet-tiles.ts";
import { TILE_RECENCY_EXCLUSION_DAYS } from "./area-intelligence.ts";

type ShopRow = {
  id: string;
  slug: string;
  name: string;
  niche: string | null;
  address: string | null;
};

export type CollagePendingPost = {
  id: string;
  shopSlug: string;
  caption: string;
  tileId: string;
  sheetId: string;
  stillUrl: string;
  scheduledFor: string | null;
  status: string;
  funnelUrl: string;
  approvalToken: string;
};

export type CollageStudioDesk = {
  origin: string;
  sheets: ReturnType<typeof collageSheetsInLibrary>;
  tenants: Array<{ slug: string; name: string; niche: string }>;
  pending: CollagePendingPost[];
  webPresence: { label: string; funnelHome: string };
};

async function loadShopBySlug(slug: string): Promise<ShopRow | null> {
  const sql = await getSql();
  const rows = await sql<ShopRow>`
    select id, slug, name, niche, address
    from shops
    where slug = ${slug.trim().toLowerCase()}
    limit 1
  `.catch(() => [] as ShopRow[]);
  return rows[0] ?? null;
}

async function recentSheetTileIds(shopId: string): Promise<string[]> {
  const sql = await getSql();
  const urls: string[] = [];
  const posts = await sql<{ asset_id: string | null; tile_id: string | null }>`
    select asset_id, tile_id from shop_social_posts
    where shop_id = ${shopId}
      and created_at >= now() - (${TILE_RECENCY_EXCLUSION_DAYS}::text || ' days')::interval
    order by created_at desc
    limit 80
  `.catch(() => []);
  for (const row of posts) {
    if (row.asset_id?.includes("/media/sheets/")) urls.push(row.asset_id);
    if (row.tile_id) urls.push(row.tile_id);
  }
  return recentTileIdsFromUrls(urls);
}

async function insertCollagePost(input: {
  shopId: string;
  token: string;
  post: StagedWeeklyPost;
  funnelUrl: string;
}): Promise<string | null> {
  const sql = await getSql();
  const caption = appendFunnelLinkToCaption(input.post.caption, input.funnelUrl);
  const tileId = input.post.tileId ?? "";
  const sheetId = input.post.sheetId ?? "";
  const id = newId("soc");
  try {
    await sql`
      insert into shop_social_posts (
        id, shop_id, asset_id, caption, channels, status, created_at,
        demand_signal_id, scheduled_for, seasonal_theme, source_video_hash, approval_token,
        tile_id, collage_sheet_id
      ) values (
        ${id}, ${input.shopId}, ${input.post.stillUrl || input.post.clipHint}, ${caption},
        ${JSON.stringify(input.post.channels)}, ${"pending_approval"}, now(),
        ${input.post.demandSignalId}, ${input.post.scheduledFor},
        ${input.post.seasonalTheme}, ${input.post.sourceVideoHash}, ${input.token},
        ${tileId}, ${sheetId}
      )
    `;
    return id;
  } catch {
    try {
      await sql`
        insert into shop_social_posts (
          id, shop_id, asset_id, caption, channels, status, created_at,
          demand_signal_id, scheduled_for, seasonal_theme, source_video_hash, approval_token
        ) values (
          ${id}, ${input.shopId}, ${input.post.stillUrl || input.post.clipHint}, ${caption},
          ${JSON.stringify(input.post.channels)}, ${"pending_approval"}, now(),
          ${input.post.demandSignalId}, ${input.post.scheduledFor},
          ${input.post.seasonalTheme}, ${input.post.sourceVideoHash}, ${input.token}
        )
      `;
      return id;
    } catch {
      return null;
    }
  }
}

function resolveLedgerSlug(input: {
  target: CollageFunnelTarget;
  ledgerSlug?: string;
}): string | null {
  if (input.target.kind === "tenant") return input.target.slug;
  const fromEnv = env("AXIOM_PLATFORM_SHOP_SLUG")?.trim();
  if (fromEnv) return fromEnv;
  if (input.ledgerSlug?.trim()) return input.ledgerSlug.trim();
  return null;
}

export async function readCollageStudioDesk(request: Request): Promise<CollageStudioDesk> {
  const origin = resolvePublicAppOrigin(request.headers.get("origin")) || "https://www.rankbotapp.com";
  const sql = await getSql();
  const tenants = await sql<{ slug: string; name: string; niche: string | null }>`
    select slug, name, niche from shops
    where slug is not null and slug not like ${"axiom-verify-%"}
    order by created_at desc
    limit 64
  `.catch(() => []);
  const pending: CollagePendingPost[] = [];
  const posts = await sql<{
    id: string;
    caption: string;
    tile_id: string;
    collage_sheet_id: string;
    asset_id: string | null;
    scheduled_for: string | null;
    status: string;
    source_video_hash: string;
    approval_token: string;
    slug: string;
  }>`
    select p.id, p.caption, coalesce(p.tile_id, '') as tile_id,
           coalesce(p.collage_sheet_id, '') as collage_sheet_id,
           p.asset_id, p.scheduled_for::text, p.status, p.source_video_hash,
           coalesce(p.approval_token, '') as approval_token, s.slug
    from shop_social_posts p
    join shops s on s.id = p.shop_id
    where p.status = ${"pending_approval"}
    order by p.created_at desc
    limit 32
  `.catch(() => []);
  for (const row of posts) {
    const target: CollageFunnelTarget =
      row.slug === env("AXIOM_PLATFORM_SHOP_SLUG")?.trim()
        ? { kind: "web_presence", label: "rankbotapp.com" }
        : { kind: "tenant", slug: row.slug, label: row.slug };
    const funnelUrl =
      target.kind === "web_presence"
        ? axiomBrandFunnelUrl({
            origin,
            tileId: row.tile_id || "unknown",
            sheetId: row.collage_sheet_id || "sheet",
            postHash: row.source_video_hash,
            mode: "b2b_contractor",
          })
        : collageFunnelUrl(origin, {
            target,
            tileId: row.tile_id || "unknown",
            sheetId: row.collage_sheet_id || "sheet",
            postHash: row.source_video_hash,
          });
    pending.push({
      id: row.id,
      shopSlug: row.slug,
      caption: row.caption,
      tileId: row.tile_id,
      sheetId: row.collage_sheet_id,
      stillUrl: row.asset_id || "",
      scheduledFor: row.scheduled_for,
      status: row.status,
      funnelUrl,
      approvalToken: row.approval_token,
    });
  }
  return {
    origin,
    sheets: collageSheetsInLibrary(),
    tenants: tenants.map((row) => ({
      slug: row.slug,
      name: row.name,
      niche: row.niche || "plumbing",
    })),
    pending,
    webPresence: {
      label: "rankbotapp.com",
      funnelHome: `${origin.replace(/\/$/, "")}/?utm_source=collage_autopilot`,
    },
  };
}

export async function assignCollageAutopilot(input: {
  request: Request;
  target: CollageFunnelTarget;
  ledgerSlug?: string;
  tenantSlug?: string;
  niche?: string;
  sheetId?: string;
  tileId?: string;
  slotCount?: number;
}): Promise<{ staged: number; token: string; postIds: string[]; error?: string }> {
  const ledgerSlug = resolveLedgerSlug({
    target: input.target,
    ledgerSlug: input.ledgerSlug || input.tenantSlug,
  });
  if (!ledgerSlug) {
    return {
      staged: 0,
      token: "",
      postIds: [],
      error: "Pick a ledger shop slug for web-presence posts (or set AXIOM_PLATFORM_SHOP_SLUG).",
    };
  }
  const shop = await loadShopBySlug(ledgerSlug);
  if (!shop) {
    return { staged: 0, token: "", postIds: [], error: `Shop not found: ${ledgerSlug}` };
  }
  const origin = resolvePublicAppOrigin(input.request.headers.get("origin")) || "https://www.rankbotapp.com";
  const niche = normalizeDemandNiche(input.niche || shop.niche || shop.slug);
  const zip = zipFromAddress(shop.address || "");
  const city = shopCity(shop.address || "");
  const state = parseUsStateFromAddress(shop.address || "");
  const areaBrief = await buildAreaStatusBrief({
    city,
    state,
    niche,
    address: shop.address || "",
    zipCode: zip,
  }).catch(() => null);

  const posts = stageWeeklyPosts({
    shopId: shop.id,
    shopName: shop.name,
    slug: input.target.kind === "tenant" ? input.target.slug : shop.slug,
    city,
    state,
    niche,
    zipCode: zip,
    origin,
    signals: [],
    areaBrief,
    existingHashes: [],
    recentTileIds: await recentSheetTileIds(shop.id),
    tenantPhone: "",
    proofSummaries: [],
  });

  const token = mintApprovalToken();
  const count = Math.max(1, Math.min(7, input.slotCount ?? 5));
  const bookPath =
    input.target.kind === "tenant"
      ? `/${input.target.slug}/book`
      : env("AXIOM_PLATFORM_BOOK_PATH")?.trim() || "/";

  const postIds: string[] = [];
  for (const post of posts.slice(0, count)) {
    if (input.sheetId && post.sheetId && post.sheetId !== input.sheetId) continue;
    if (input.tileId && post.tileId !== input.tileId) continue;
    const hash =
      post.sourceVideoHash ||
      collagePostHash({
        shopId: shop.id,
        niche,
        sheetId: post.sheetId || input.sheetId || "",
        tileId: post.tileId || input.tileId || "",
        postDateLocal: post.postDateLocal,
        theme: post.seasonalTheme,
      });
    const sheetId = post.sheetId || input.sheetId || "sheet";
    const tileId = post.tileId || input.tileId || hash.slice(0, 8);
    const funnel = collageFunnelUrl(origin, {
      target: input.target,
      tileId,
      sheetId,
      postHash: hash,
      bookPath,
      service: collageServiceHintFromTile(sheetId, tileId),
    });
    const id = await insertCollagePost({ shopId: shop.id, token, post: { ...post, sourceVideoHash: hash }, funnelUrl: funnel });
    if (id) postIds.push(id);
  }
  return { staged: postIds.length, token, postIds };
}

export async function approveCollagePosts(input: {
  shopSlug: string;
  token?: string;
  postIds?: string[];
}): Promise<{ approved: number }> {
  const shop = await loadShopBySlug(input.shopSlug);
  if (!shop) return { approved: 0 };
  const sql = await getSql();
  const token = (input.token || "").trim();
  if (token) {
    const rows = await sql<{ n: number }>`
      with u as (
        update shop_social_posts
        set status = ${"approved"}, approval_token = ${""}
        where shop_id = ${shop.id} and approval_token = ${token} and status = ${"pending_approval"}
        returning 1
      )
      select count(*)::int as n from u
    `.catch(() => [{ n: 0 }]);
    return { approved: Number(rows[0]?.n) || 0 };
  }
  const ids = (input.postIds || []).filter(Boolean);
  if (!ids.length) return { approved: 0 };
  const rows = await sql<{ n: number }>`
    with u as (
      update shop_social_posts
      set status = ${"approved"}, approval_token = ${""}
      where shop_id = ${shop.id} and id = any(${ids}::text[]) and status = ${"pending_approval"}
      returning 1
    )
    select count(*)::int as n from u
  `.catch(() => [{ n: 0 }]);
  return { approved: Number(rows[0]?.n) || 0 };
}

export async function recordCollageEngagement(input: {
  tileId: string;
  sheetId?: string;
  collageHash?: string;
  leadId: string;
  dwellMs?: number;
}): Promise<void> {
  const { recordFunnelEvent } = await import("./growth-engine.server");
  await recordFunnelEvent({
    leadId: input.leadId,
    event: input.dwellMs ? "dwell_ms" : "clicked",
    trade: input.sheetId || "collage",
    dwellMs: input.dwellMs ?? 0,
    meta: {
      tile_id: input.tileId,
      collage_hash: input.collageHash || "",
      sheet_id: input.sheetId || "",
      source: "collage_autopilot",
      utm_source: "autopilot",
      utm_campaign: "axiom_brand",
    },
  });
}