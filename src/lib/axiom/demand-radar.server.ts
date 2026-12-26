import { getSql } from "@/lib/db";
import { env } from "@/lib/env.server";
import { newId } from "@/lib/utils";
import { shopCity } from "./avatar";
import { areaBriefToDemandSignals, parseUsStateFromAddress } from "./area-intelligence.ts";
import { buildAreaStatusBrief } from "./area-intelligence.server";
import { evaluateDispatchGate } from "./autopilot-limits";
import {
  NOAA_ALERTS_URL,
  WEEKLY_POST_MAX,
  WEEKLY_POST_MIN,
  isReserved555Number,
  mapNoaaFeaturesToSignals,
  normalizeDemandNiche,
  ownerApprovalSms,
  approvalBriefSnapshot,
  stageWeeklyPosts,
  zipFromAddress,
  type ApprovalPack,
  type ApprovalPost,
  type DemandNiche,
  type DemandSignal,
  type NoaaAlertFeature,
  type StagedWeeklyPost,
} from "./demand-radar.ts";
import { mintApprovalToken } from "./demand-radar-crypto.server.ts";
import { parseOutreachMode } from "./outreach-queue.ts";
import { resolvePublicAppOrigin } from "./public-app-url.ts";
import { recentTileIdsFromUrls } from "./sheet-tiles.ts";
import { TILE_RECENCY_EXCLUSION_DAYS } from "./area-intelligence.ts";
import { loadShopSocialAccounts } from "./social-publish.server";
import { summarizeConnectedChannels } from "./social-publish.ts";

export type { ApprovalPack, ApprovalPost };

type ShopRow = {
  id: string;
  slug: string;
  name: string;
  niche: string | null;
  address: string | null;
  owner_phone: string | null;
  notify_phone: string | null;
  notification_phone: string | null;
};

export async function fetchNoaaAlerts(): Promise<NoaaAlertFeature[]> {
  const res = await fetch(NOAA_ALERTS_URL, {
    headers: {
      Accept: "application/geo+json",
      "User-Agent": "AxiomDemandRadar/1.0 (rankbotapp.com; demand-radar)",
    },
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) return [];
  const body = (await res.json()) as { features?: NoaaAlertFeature[] };
  return Array.isArray(body.features) ? body.features : [];
}

async function loadActiveShops(): Promise<ShopRow[]> {
  const sql = await getSql();
  return sql<ShopRow>`
    select id, slug, name, niche, address, owner_phone, notify_phone, notification_phone
    from shops
    where slug is not null and slug not like ${"axiom-verify-%"}
    order by created_at desc
    limit 48
  `.catch(() => [] as ShopRow[]);
}

async function persistSignal(signal: DemandSignal): Promise<void> {
  const sql = await getSql();
  await sql`
    insert into local_demand_signals (
      id, zip_code, niche, signal_type, headline, summary, urgency_score, expires_at
    ) values (
      ${signal.id.slice(0, 80)}, ${signal.zipCode}, ${signal.niche}, ${signal.signalType},
      ${signal.headline}, ${signal.summary}, ${signal.urgencyScore},
      ${signal.expiresAt}
    )
    on conflict (id) do nothing
  `.catch(() => undefined);
}

async function recentSheetTileIds(shopId: string): Promise<string[]> {
  const sql = await getSql();
  const urls: string[] = [];
  try {
    const assets = await sql<{ still_url: string }>`
      select still_url from shop_publish_assets
      where shop_id = ${shopId}
        and still_url like ${"/media/sheets/%"}
        and last_posted_at >= now() - (${TILE_RECENCY_EXCLUSION_DAYS}::text || ' days')::interval
      order by last_posted_at desc
      limit 80
    `;
    urls.push(...assets.map((row) => row.still_url));
  } catch {
    /* table optional */
  }
  try {
    const posts = await sql<{ asset_id: string | null }>`
      select asset_id from shop_social_posts
      where shop_id = ${shopId}
        and asset_id like ${"/media/sheets/%"}
        and created_at >= now() - (${TILE_RECENCY_EXCLUSION_DAYS}::text || ' days')::interval
      order by created_at desc
      limit 80
    `;
    for (const row of posts) {
      if (row.asset_id) urls.push(row.asset_id);
    }
  } catch {
    /* column optional */
  }
  return recentTileIdsFromUrls(urls);
}

async function existingHashes(shopId: string): Promise<string[]> {
  const sql = await getSql();
  const rows = await sql<{ source_video_hash: string }>`
    select source_video_hash from shop_social_posts
    where shop_id = ${shopId} and source_video_hash <> ''
  `.catch(() => [] as { source_video_hash: string }[]);
  return rows.map((row) => row.source_video_hash);
}

/** Public tenant line for the "Text CHECK to ..." CTA. 555 numbers are never printed. */
async function tenantCaptionPhone(shopId: string): Promise<string> {
  const sql = await getSql();
  const rows = await sql<{ axiom_phone_number: string | null }>`
    select axiom_phone_number from shops where id = ${shopId} limit 1
  `.catch(() => [] as { axiom_phone_number: string | null }[]);
  const phone = (rows[0]?.axiom_phone_number || "").trim();
  return phone && !isReserved555Number(phone) ? phone : "";
}

/** Recent real job captions for the proof-of-work line. */
async function recentProofSummaries(shopId: string): Promise<string[]> {
  const sql = await getSql();
  const rows = await sql<{ caption: string }>`
    select caption from portfolio_items
    where shop_id = ${shopId} and coalesce(caption, '') <> ''
    order by created_at desc
    limit 7
  `.catch(() => [] as { caption: string }[]);
  return rows.map((row) => row.caption);
}

async function insertStagedPost(input: {
  shopId: string;
  token: string;
  post: StagedWeeklyPost;
}): Promise<boolean> {
  const sql = await getSql();
  try {
    await sql`
      insert into shop_social_posts (
        id, shop_id, asset_id, caption, channels, status, created_at,
        demand_signal_id, scheduled_for, seasonal_theme, source_video_hash, approval_token
      ) values (
        ${newId("soc")}, ${input.shopId}, ${input.post.stillUrl || input.post.clipHint}, ${input.post.caption},
        ${JSON.stringify(input.post.channels)}, ${"pending_approval"}, now(),
        ${input.post.demandSignalId}, ${input.post.scheduledFor},
        ${input.post.seasonalTheme}, ${input.post.sourceVideoHash}, ${input.token}
      )
    `;
    return true;
  } catch {
    return false;
  }
}

export async function seedAutopilotWeekForShopInternal(shopId: string, origin?: string): Promise<number> {
  const publicOrigin = resolvePublicAppOrigin(origin) || "https://www.rankbotapp.com";
  const sql = await getSql();
  const rows = await sql<ShopRow>`
    select id, slug, name, niche, address, owner_phone, notify_phone, notification_phone
    from shops where id = ${shopId} limit 1
  `.catch(() => [] as ShopRow[]);
  const shop = rows[0];
  if (!shop) return 0;
  const niche = normalizeDemandNiche(shop.niche || shop.slug);
  const zip = zipFromAddress(shop.address || "");
  const city = shopCity(shop.address || "") || shop.slug;
  const state = parseUsStateFromAddress(shop.address || "") || "OR";
  const areaBrief = await buildAreaStatusBrief({
    city,
    state,
    niche,
    address: shop.address || "",
    zipCode: zip,
  }).catch(() => null);
  const alerts = await fetchNoaaAlerts().catch(() => [] as NoaaAlertFeature[]);
  const mapped = mapNoaaFeaturesToSignals(alerts, zip, niche);
  const areaSignals = areaBrief ? areaBriefToDemandSignals(areaBrief, zip) : [];
  for (const signal of [...mapped, ...areaSignals]) {
    await persistSignal(signal);
  }
  const token = mintApprovalToken();
  const posts = stageWeeklyPosts({
    shopId: shop.id,
    shopName: shop.name,
    slug: shop.slug,
    city,
    state,
    niche,
    zipCode: zip,
    origin: publicOrigin,
    signals: [...mapped, ...areaSignals],
    areaBrief,
    existingHashes: await existingHashes(shop.id),
    recentTileIds: await recentSheetTileIds(shop.id),
    tenantPhone: await tenantCaptionPhone(shop.id),
    proofSummaries: await recentProofSummaries(shop.id),
  });
  const keep = posts.slice(0, Math.max(WEEKLY_POST_MIN, Math.min(WEEKLY_POST_MAX, posts.length)));
  let staged = 0;
  for (const post of keep) {
    const ok = await insertStagedPost({ shopId: shop.id, token, post });
    if (ok) staged += 1;
  }
  return staged;
}

export async function runDemandRadarSweep(origin?: string): Promise<{
  shops: number;
  signals: number;
  staged: number;
}> {
  const publicOrigin = resolvePublicAppOrigin(origin) || "https://www.rankbotapp.com";
  const shops = await loadActiveShops();
  const alerts = await fetchNoaaAlerts().catch(() => [] as NoaaAlertFeature[]);
  let signals = 0;
  let staged = 0;
  for (const shop of shops) {
    const niche = normalizeDemandNiche(shop.niche || shop.slug);
    const zip = zipFromAddress(shop.address || "");
    const mapped = mapNoaaFeaturesToSignals(alerts, zip, niche);
    const city = shopCity(shop.address || "");
    const state = parseUsStateFromAddress(shop.address || "");
    const areaBrief = await buildAreaStatusBrief({
      city,
      state,
      niche,
      address: shop.address || "",
      zipCode: zip,
    }).catch(() => null);
    const areaSignals = areaBrief ? areaBriefToDemandSignals(areaBrief, zip) : [];
    for (const signal of [...mapped, ...areaSignals]) {
      await persistSignal(signal);
      signals += 1;
    }
    const token = mintApprovalToken();
    const posts = stageWeeklyPosts({
      shopId: shop.id,
      shopName: shop.name,
      slug: shop.slug,
      city,
      state,
      niche,
      zipCode: zip,
      origin: publicOrigin,
      signals: [...mapped, ...areaSignals],
      areaBrief,
      existingHashes: await existingHashes(shop.id),
      recentTileIds: await recentSheetTileIds(shop.id),
      tenantPhone: await tenantCaptionPhone(shop.id),
      proofSummaries: await recentProofSummaries(shop.id),
    });
    const keep = posts.slice(0, Math.max(WEEKLY_POST_MIN, Math.min(WEEKLY_POST_MAX, posts.length)));
    for (const post of keep) {
      const ok = await insertStagedPost({ shopId: shop.id, token, post });
      if (ok) staged += 1;
    }
  }
  return { shops: shops.length, signals, staged };
}

export async function runSundayApprovalNudges(origin?: string): Promise<{ shops: number; sent: number; simulated: number }> {
  const publicOrigin = resolvePublicAppOrigin(origin) || "https://www.rankbotapp.com";
  const sql = await getSql();
  const rows = await sql<{
    shop_id: string;
    slug: string;
    name: string;
    approval_token: string;
    n: number;
    owner_phone: string | null;
    notify_phone: string | null;
    notification_phone: string | null;
  }>`
    select p.shop_id, s.slug, s.name, p.approval_token, count(*)::int as n,
           s.owner_phone, s.notify_phone, s.notification_phone
    from shop_social_posts p
    join shops s on s.id = p.shop_id
    where p.status = ${"pending_approval"} and p.approval_token <> ''
    group by p.shop_id, s.slug, s.name, p.approval_token, s.owner_phone, s.notify_phone, s.notification_phone
    limit 48
  `.catch(() => []);

  let sent = 0;
  let simulated = 0;
  for (const row of rows) {
    const phone = row.notification_phone || row.notify_phone || row.owner_phone || "";
    if (!phone || isReserved555Number(phone)) continue;
    const url = `${publicOrigin.replace(/\/$/, "")}/t/${row.slug}/approve?token=${encodeURIComponent(row.approval_token)}`;
    const body = ownerApprovalSms({ shopName: row.name, count: Number(row.n), approveUrl: url });
    const live = parseOutreachMode(env("OUTREACH_MODE")) === "live";
    const gate = evaluateDispatchGate({ now: new Date(), channel: "sms", purpose: "owner_ops" });
    if (!gate.allowed) continue;
    if (!live) {
      simulated += 1;
      continue;
    }
    const { notifyShop } = await import("./notify.server");
    await notifyShop(row.shop_id, {
      kind: "inquiry",
      subject: "Weekly posts ready",
      body,
    }).catch(() => undefined);
    sent += 1;
  }
  return { shops: rows.length, sent, simulated };
}

export async function loadApprovalPack(slug: string, token: string): Promise<ApprovalPack | null> {
  const clean = slug.trim().toLowerCase();
  const key = token.trim();
  if (!clean || !key) return null;
  const sql = await getSql();
  const shops = await sql<{ id: string; name: string; slug: string }>`
    select id, name, slug from shops where slug = ${clean} limit 1
  `.catch(() => []);
  const shop = shops[0];
  if (!shop) return null;
  const posts = await sql<{
    id: string;
    caption: string;
    seasonal_theme: string;
    scheduled_for: string | null;
    source_video_hash: string;
    status: string;
  }>`
    select id, caption, seasonal_theme, scheduled_for::text, source_video_hash, status
    from shop_social_posts
    where shop_id = ${shop.id} and approval_token = ${key} and status = ${"pending_approval"}
    order by scheduled_for asc nulls last, created_at asc
  `.catch(() => []);
  if (!posts.length) return null;
  const areaBrief = await import("./area-intelligence.server").then((mod) => mod.buildAreaStatusBriefForShop(clean)).catch(() => null);
  const accounts = await loadShopSocialAccounts(shop.id).catch(() => []);
  const connectedChannels = summarizeConnectedChannels(accounts).map((row) => ({
    channel: row.channel,
    connected: row.connected,
    status: row.status,
    expiresAt: row.expiresAt,
    expiresWithinDays: row.expiresWithinDays,
  }));
  return {
    slug: shop.slug,
    shopName: shop.name,
    token: key,
    areaBrief: areaBrief ? approvalBriefSnapshot(areaBrief) : undefined,
    connectedChannels,
    posts: posts.map((row) => ({
      id: row.id,
      caption: row.caption,
      seasonalTheme: row.seasonal_theme,
      scheduledFor: row.scheduled_for,
      sourceVideoHash: row.source_video_hash,
      status: row.status,
    })),
  };
}

export async function applyApprovalAction(input: {
  slug: string;
  token: string;
  action: "approve_all" | "approve" | "swap" | "caption";
  postId?: string;
  caption?: string;
}): Promise<ApprovalPack | { error: string; status: number }> {
  const pack = await loadApprovalPack(input.slug, input.token);
  if (!pack) return { error: "This approval link is expired or already used.", status: 404 };
  const sql = await getSql();
  const shops = await sql<{ id: string }>`select id from shops where slug = ${pack.slug} limit 1`;
  const shopId = shops[0]?.id;
  if (!shopId) return { error: "Shop not found", status: 404 };

  if (input.action === "approve_all") {
    await sql`
      update shop_social_posts
      set status = ${"approved"}, approval_token = ${""}
      where shop_id = ${shopId} and approval_token = ${input.token} and status = ${"pending_approval"}
    `;
    return { slug: pack.slug, shopName: pack.shopName, token: "", posts: [] };
  }

  const postId = (input.postId || "").trim();
  if (!postId) return { error: "Pick a post.", status: 400 };
  const owned = pack.posts.some((row) => row.id === postId);
  if (!owned) return { error: "That post is not on this link.", status: 404 };

  if (input.action === "approve") {
    await sql`
      update shop_social_posts
      set status = ${"approved"}
      where id = ${postId} and shop_id = ${shopId} and approval_token = ${input.token}
    `;
  } else if (input.action === "caption") {
    const caption = (input.caption || "").replace(/\s+/g, " ").trim().slice(0, 420);
    if (!caption) return { error: "Caption cannot be empty.", status: 400 };
    await sql`
      update shop_social_posts set caption = ${caption}
      where id = ${postId} and shop_id = ${shopId} and approval_token = ${input.token}
    `;
  } else if (input.action === "swap") {
    const current = pack.posts.find((row) => row.id === postId);
    const nextTheme = `${current?.seasonalTheme || "local"}_alt`;
    const nextCaption = (current?.caption || "").replace(/: /, ": Alt cut — ");
    await sql`
      update shop_social_posts
      set seasonal_theme = ${nextTheme}, caption = ${nextCaption.slice(0, 420)}
      where id = ${postId} and shop_id = ${shopId} and approval_token = ${input.token}
    `;
  }

  const next = await loadApprovalPack(input.slug, input.token);
  return next || { error: "Approved. Nothing left on this link.", status: 200 };
}
