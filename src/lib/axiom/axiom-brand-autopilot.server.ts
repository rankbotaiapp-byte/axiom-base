import { getSql } from "@/lib/db";
import { env } from "@/lib/env.server";
import { newId } from "@/lib/utils";
import { shopCity } from "./avatar";
import { buildAreaStatusBrief } from "./area-intelligence.server";
import { parseUsStateFromAddress, planCollageWeek } from "./area-intelligence.ts";
import { collagePostHash, tileFromSheet } from "./collage-studio.ts";
import {
  axiomBrandCaption,
  axiomBrandChannelLabel,
  axiomBrandFunnelUrl,
  AXIOM_BRAND_CHANNELS,
  AXIOM_BRAND_ORIGIN,
  channelsForBrandPost,
  parseAxiomBrandFunnelMode,
  type AxiomBrandChannelRow,
  type AxiomBrandFunnelMode,
} from "./axiom-brand-autopilot.ts";
import { SOCIAL_PUBLISH_TARGETS, type SocialPublishTarget } from "./autopilot-publish.ts";
import { mintApprovalToken } from "./demand-radar-crypto.server.ts";
import { normalizeDemandNiche, zipFromAddress } from "./demand-radar.ts";
import { resolvePublicAppOrigin } from "./public-app-url.ts";
import {
  gateAutopilotChannels,
  socialPermissionsFromAccounts,
  webPermissionFromProfile,
  type ChannelPermission,
} from "./sheet-tiles.ts";
import { loadShopSocialAccounts } from "./social-publish.server";
import { summarizeConnectedChannels } from "./social-publish.ts";

type ShopRow = {
  id: string;
  slug: string;
  name: string;
  niche: string | null;
  address: string | null;
  trade_profile: string | null;
};

function parseProfile(raw: string | null): Record<string, unknown> {
  if (!raw?.trim()) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function resolveAxiomBrandLedgerSlug(explicit?: string): string {
  const fromEnv = env("AXIOM_PLATFORM_SHOP_SLUG")?.trim();
  if (fromEnv) return fromEnv;
  const arg = (explicit || "").trim();
  return arg;
}

async function loadBrandShop(slug: string): Promise<ShopRow | null> {
  if (!slug) return null;
  const sql = await getSql();
  const rows = await sql<ShopRow>`
    select id, slug, name, niche, address, trade_profile
    from shops
    where slug = ${slug.trim().toLowerCase()}
    limit 1
  `.catch(() => [] as ShopRow[]);
  return rows[0] ?? null;
}

async function brandPermissions(shop: ShopRow): Promise<ChannelPermission[]> {
  const profile = parseProfile(shop.trade_profile);
  const accounts = await loadShopSocialAccounts(shop.id).catch(() => []);
  return [
    ...[webPermissionFromProfile(profile)].filter((row): row is ChannelPermission => Boolean(row)),
    ...socialPermissionsFromAccounts(accounts),
  ];
}

export async function readAxiomBrandProfile(request: Request, ledgerSlug?: string): Promise<{
  ledgerSlug: string | null;
  shopName: string | null;
  origin: string;
  funnelHome: string;
  channels: AxiomBrandChannelRow[];
  connectedSummary: ReturnType<typeof summarizeConnectedChannels>;
}> {
  const origin = resolvePublicAppOrigin(request.headers.get("origin")) || AXIOM_BRAND_ORIGIN;
  const slug = resolveAxiomBrandLedgerSlug(ledgerSlug);
  const shop = slug ? await loadBrandShop(slug) : null;
  if (!shop) {
    return {
      ledgerSlug: slug || null,
      shopName: null,
      origin,
      funnelHome: `${origin.replace(/\/$/, "")}/?utm_source=autopilot&utm_campaign=axiom_brand`,
      channels: AXIOM_BRAND_CHANNELS.map((target) => ({
        target,
        label: axiomBrandChannelLabel(target),
        connected: target === "web_storefront",
        ownerGranted: false,
        autopilotEnabled: false,
        status: slug ? "no_ledger_shop" : "unset_ledger",
        expiresAt: null,
        gateReason: "no_permission_record",
      })),
      connectedSummary: [],
    };
  }
  const permissions = await brandPermissions(shop);
  const gate = gateAutopilotChannels(SOCIAL_PUBLISH_TARGETS, permissions);
  const accounts = await loadShopSocialAccounts(shop.id).catch(() => []);
  const summary = summarizeConnectedChannels(accounts);

  const channels: AxiomBrandChannelRow[] = AXIOM_BRAND_CHANNELS.map((target) => {
    const perm = permissions.find((row) => row.target === target);
    const blocked = gate.blocked.find((row) => row.target === target);
    const summaryRow = summary.find((row) => row.channel === target || (target === "google_business" && row.channel === "gbp"));
    const connected =
      target === "web_storefront" ? true : Boolean(summaryRow?.connected || perm?.credential?.hasAccessToken);
    return {
      target,
      label: axiomBrandChannelLabel(target),
      connected,
      ownerGranted: perm?.owner_granted === true,
      autopilotEnabled: perm?.autopilot_enabled === true,
      status: summaryRow?.status || (connected ? "connected" : "disconnected"),
      expiresAt: summaryRow?.expiresAt ?? null,
      gateReason: blocked?.reason ?? null,
    };
  });

  return {
    ledgerSlug: shop.slug,
    shopName: shop.name,
    origin,
    funnelHome: axiomBrandFunnelUrl({
      origin,
      tileId: "preview",
      sheetId: "brand",
      postHash: "preview",
      mode: "b2b_contractor",
    }),
    channels,
    connectedSummary: summary,
  };
}

export async function updateAxiomBrandChannelToggles(input: {
  ledgerSlug: string;
  toggles: Partial<Record<SocialPublishTarget, { ownerGranted: boolean; autopilotEnabled: boolean }>>;
}): Promise<{ ok: boolean; error?: string }> {
  const shop = await loadBrandShop(input.ledgerSlug);
  if (!shop) return { ok: false, error: "Ledger shop not found." };
  const sql = await getSql();
  const profile = parseProfile(shop.trade_profile);
  const bag =
    profile.autopilotPermissions && typeof profile.autopilotPermissions === "object"
      ? { ...(profile.autopilotPermissions as Record<string, unknown>) }
      : {};

  const web = input.toggles.web_storefront;
  if (web) {
    bag.web_storefront = { owner_granted: web.ownerGranted, autopilot_enabled: web.autopilotEnabled };
    profile.autopilotPermissions = bag;
    await sql`update shops set trade_profile = ${JSON.stringify(profile)} where id = ${shop.id}`.catch(() => undefined);
  }

  for (const target of ["facebook", "instagram", "google_business"] as const) {
    const toggle = input.toggles[target];
    if (!toggle) continue;
    const platform = target === "google_business" ? "gbp" : target;
    const rows = await sql<{ id: string; meta: unknown }>`
      select id, meta from shop_social_accounts
      where shop_id = ${shop.id} and platform = ${platform}
      limit 1
    `.catch(() => []);
    const row = rows[0];
    if (!row) continue;
    let meta: Record<string, unknown> = {};
    if (row.meta && typeof row.meta === "object") meta = { ...(row.meta as Record<string, unknown>) };
    else if (typeof row.meta === "string") {
      try {
        meta = JSON.parse(row.meta) as Record<string, unknown>;
      } catch {
        meta = {};
      }
    }
    meta.owner_granted = toggle.ownerGranted;
    meta.autopilot_enabled = toggle.autopilotEnabled;
    await sql`
      update shop_social_accounts set meta = ${JSON.stringify(meta)}::jsonb, updated_at = now()
      where id = ${row.id}
    `.catch(() => undefined);
  }
  return { ok: true };
}

async function insertBrandPost(input: {
  shopId: string;
  token: string;
  caption: string;
  stillUrl: string;
  tileId: string;
  sheetId: string;
  hash: string;
  channels: SocialPublishTarget[];
  scheduledFor: string;
  theme: string;
}): Promise<string | null> {
  const sql = await getSql();
  const id = newId("soc");
  try {
    await sql`
      insert into shop_social_posts (
        id, shop_id, asset_id, caption, channels, status, created_at,
        scheduled_for, seasonal_theme, source_video_hash, approval_token,
        tile_id, collage_sheet_id
      ) values (
        ${id}, ${input.shopId}, ${input.stillUrl}, ${input.caption},
        ${JSON.stringify(input.channels)}, ${"pending_approval"}, now(),
        ${input.scheduledFor}, ${input.theme}, ${input.hash}, ${input.token},
        ${input.tileId}, ${input.sheetId}
      )
    `;
    return id;
  } catch {
    try {
      await sql`
        insert into shop_social_posts (
          id, shop_id, asset_id, caption, channels, status, created_at,
          scheduled_for, seasonal_theme, source_video_hash, approval_token
        ) values (
          ${id}, ${input.shopId}, ${input.stillUrl}, ${input.caption},
          ${JSON.stringify(input.channels)}, ${"pending_approval"}, now(),
          ${input.scheduledFor}, ${input.theme}, ${input.hash}, ${input.token}
        )
      `;
      return id;
    } catch {
      return null;
    }
  }
}

export async function stageAxiomBrandCollagePack(input: {
  request: Request;
  ledgerSlug: string;
  niche?: string;
  sheetId?: string;
  tileId?: string;
  slotCount?: number;
  funnelMode: AxiomBrandFunnelMode;
  channelTargets?: SocialPublishTarget[];
}): Promise<{ staged: number; token: string; postIds: string[]; error?: string }> {
  const shop = await loadBrandShop(input.ledgerSlug);
  if (!shop) {
    return { staged: 0, token: "", postIds: [], error: "Set AXIOM_PLATFORM_SHOP_SLUG or pick a ledger shop." };
  }
  const permissions = await brandPermissions(shop);
  const gate = gateAutopilotChannels(SOCIAL_PUBLISH_TARGETS, permissions);
  const channels = channelsForBrandPost(input.channelTargets, gate.allowed);
  const origin = resolvePublicAppOrigin(input.request.headers.get("origin")) || AXIOM_BRAND_ORIGIN;
  const niche = normalizeDemandNiche(input.niche || shop.niche || "plumbing");
  const city = shopCity(shop.address || "");
  const state = parseUsStateFromAddress(shop.address || "");
  const zip = zipFromAddress(shop.address || "");
  const areaBrief = await buildAreaStatusBrief({
    city: city || "Portland",
    state: state || "OR",
    niche,
    address: shop.address || "",
    zipCode: zip,
  }).catch(() => null);

  const slots = areaBrief
    ? planCollageWeek(areaBrief, { slotCount: input.slotCount ?? 5, recentTileIds: [] })
  : [];

  const token = mintApprovalToken();
  const postIds: string[] = [];
  const count = Math.max(1, Math.min(7, input.slotCount ?? 5));

  const workSlots =
    slots.length > 0
      ? slots.slice(0, count)
      : Array.from({ length: count }, (_, index) => ({
          tileId: input.tileId,
          sheetId: input.sheetId,
          stillUrl: input.tileId && input.sheetId ? tileFromSheet(input.sheetId, input.tileId)?.stillUrl : undefined,
          headline: `${niche} crews — book-ready this week`,
          seasonalTheme: "evergreen_brand",
          postDate: new Date(Date.now() + (index + 1) * 86_400_000).toISOString().slice(0, 10),
        }));

  for (const slot of workSlots) {
    let tileId = slot.tileId || input.tileId || "";
    let sheetId = slot.sheetId || input.sheetId || "";
    let stillUrl = slot.stillUrl || "";
    if (input.tileId && input.sheetId) {
      const forced = tileFromSheet(input.sheetId, input.tileId);
      if (forced) {
        tileId = forced.id;
        sheetId = forced.sheetId;
        stillUrl = forced.stillUrl;
      }
    }
    if (!stillUrl || !tileId) continue;
    if (input.sheetId && sheetId !== input.sheetId) continue;

    const hash = collagePostHash({
      shopId: shop.id,
      niche,
      sheetId,
      tileId,
      postDateLocal: slot.postDate || "",
      theme: slot.seasonalTheme || "brand",
    });
    const funnelUrl = axiomBrandFunnelUrl({
      origin,
      tileId,
      sheetId,
      postHash: hash,
      mode: input.funnelMode,
    });
    const caption = axiomBrandCaption({
      mode: input.funnelMode,
      niche,
      headline: slot.headline || "",
      theme: slot.seasonalTheme || "brand",
      city,
      contractorSummary: areaBrief?.contractorSummary,
      funnelUrl,
      gbpBody: false,
    });
    const scheduled = `${slot.postDate || new Date().toISOString().slice(0, 10)}T17:00:00.000Z`;
    const id = await insertBrandPost({
      shopId: shop.id,
      token,
      caption,
      stillUrl,
      tileId,
      sheetId,
      hash,
      channels,
      scheduledFor: scheduled,
      theme: slot.seasonalTheme || "brand",
    });
    if (id) postIds.push(id);
  }

  if (!postIds.length) {
    return { staged: 0, token: "", postIds: [], error: "No tiles matched — pick a sheet tile." };
  }
  return { staged: postIds.length, token, postIds };
}

export async function skipAxiomBrandPosts(input: {
  shopSlug: string;
  token?: string;
  postIds?: string[];
}): Promise<{ skipped: number }> {
  const shop = await loadBrandShop(input.shopSlug);
  if (!shop) return { skipped: 0 };
  const sql = await getSql();
  const token = (input.token || "").trim();
  if (token) {
    const rows = await sql<{ n: number }>`
      with u as (
        update shop_social_posts
        set status = ${"skipped"}, approval_token = ${""}
        where shop_id = ${shop.id} and approval_token = ${token} and status = ${"pending_approval"}
        returning 1
      )
      select count(*)::int as n from u
    `.catch(() => [{ n: 0 }]);
    return { skipped: Number(rows[0]?.n) || 0 };
  }
  const ids = (input.postIds || []).filter(Boolean);
  if (!ids.length) return { skipped: 0 };
  const rows = await sql<{ n: number }>`
    with u as (
      update shop_social_posts
      set status = ${"skipped"}, approval_token = ${""}
      where shop_id = ${shop.id} and id = any(${ids}::text[]) and status = ${"pending_approval"}
      returning 1
    )
    select count(*)::int as n from u
  `.catch(() => [{ n: 0 }]);
  return { skipped: Number(rows[0]?.n) || 0 };
}

export { parseAxiomBrandFunnelMode };