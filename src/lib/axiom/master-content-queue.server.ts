import { sheetTileById, sheetTileUrl, sheetsForNiche } from "@/config/niche-sheets";
import type { Sql } from "@/lib/db";
import { connectedZernioChannels } from "@/lib/zernio";
import { collageFunnelUrl, collageServiceHintFromTile, tenantBookingPath } from "./collage-studio";
import { redactSecrets } from "./master-copilot";
import { shopMediaPath } from "./media-slots";
import { isOwnerProofAsset, masterProofImageUrl } from "./proof-asset-url";

export const CONTENT_STATES = ["pending_review", "approved", "scheduled", "published", "failed"] as const;
export type ContentState = typeof CONTENT_STATES[number];
export type ContentAction = "approve" | "reject" | "retry";

type ContentRow = {
  id: string;
  shop_id: string;
  slug: string | null;
  niche: string | null;
  state: ContentState;
  caption: string;
  asset_id: string | null;
  tile_id: string;
  collage_sheet_id: string;
  source_video_hash: string;
  seasonal_theme: string;
  scheduled_for: Date | string | null;
  headline: string | null;
  relevant: boolean;
  channels: string;
  connected: string[];
  profile_id: string | null;
  last_error: string;
};

export function safePostError(message: string): string {
  if (/authorization|basic\s+\S+|api[-_ ]?key|password|sb_secret_|r8_|postgresql:\/\//i.test(message)) {
    return "Account request failed. Check credentials.";
  }
  return String(redactSecrets(message)).slice(0, 400);
}

function accountConnected(row: ContentRow, zernio?: Set<string>): boolean {
  try {
    const channels: unknown = JSON.parse(row.channels);
    return Array.isArray(channels) && channels.length > 0 && channels.every((channel: unknown) => {
      if (typeof channel !== "string") return false;
      const platform = ["google_business", "googlebusiness"].includes(channel) ? "gbp" : channel;
      return row.connected.includes(platform) || zernio?.has(platform);
    });
  } catch {
    return false;
  }
}

function assetPath(asset: string | null, origin: string): string {
  if (!asset) return "";
  if (/^med_[a-zA-Z0-9]+$/.test(asset)) return shopMediaPath(asset);
  const proof = masterProofImageUrl(asset, origin);
  if (proof) return proof;
  try {
    const url = new URL(asset, origin);
    if (url.origin !== origin || !/^\/(?:media|layout)\/.+\.(webp|png|jpe?g)$/i.test(url.pathname)) return "";
    return url.pathname;
  } catch {
    return "";
  }
}

function contentItem(row: ContentRow, origin: string, zernio?: Set<string>) {
  const slug = row.slug ?? "";
  const image = assetPath(row.asset_id, origin);
  const tileId = row.tile_id || image.match(/\/([a-z0-9_]+)\.webp$/i)?.[1] || "";
  const tile = sheetTileById(tileId);
  const tilePath = tile ? sheetTileUrl(tile.tile, tile.sheet.niche) : "";
  const imageUrl = row.asset_id ? image : tilePath;
  const validSlug = /^[a-z0-9][a-z0-9_-]*$/i.test(slug);
  const sheetId = row.collage_sheet_id || tile?.sheet.id || "";
  const ctaUrl = validSlug ? collageFunnelUrl(origin, {
    target: { kind: "tenant", slug, label: slug },
    sheetId,
    tileId,
    postHash: row.source_video_hash,
    bookPath: tenantBookingPath(slug),
    service: collageServiceHintFromTile(sheetId, tileId),
  }) : null;
  // Never turn an arbitrary caption URL into a clickable master link.
  const links = row.caption.match(/https?:\/\/[^\s<>"']+/gi) ?? [];
  const validCtaLink = Boolean(ctaUrl) && links.length > 0 && links.every((link) => {
    try {
      const url = new URL(link);
      return url.origin === origin && url.pathname.replace(/\/$/, "") === `/t/${slug}` && !url.username && !url.password;
    } catch {
      return false;
    }
  });
  const scheduledFor = row.scheduled_for ? new Date(row.scheduled_for).toISOString() : null;
  const trigger = row.headline || row.seasonal_theme.replaceAll("_", " ");
  return {
    postId: row.id, shopId: row.shop_id, slug, niche: row.niche || "Unknown", status: row.state,
    weatherOrDateTrigger: [trigger, scheduledFor?.slice(0, 10)].filter(Boolean).join(" · ") || "No trigger",
    scheduledFor, tileId, imageUrl: imageUrl || null, caption: row.caption, ctaUrl,
    last_error: safePostError(row.last_error),
    checklist: {
      weatherOrDateRelevant: row.relevant,
      imageFromNichePool: Boolean(
        isOwnerProofAsset(row.asset_id) || isOwnerProofAsset(imageUrl) ||
        (tile && imageUrl === tilePath && sheetsForNiche(row.niche).includes(tile.sheet)
          && (!row.collage_sheet_id || row.collage_sheet_id === tile.sheet.id)),
      ),
      validCtaLink,
      accountConnected: accountConnected(row, zernio),
    },
  };
}

export type ContentItem = ReturnType<typeof contentItem>;
export type ContentQueue = { items: ContentItem[]; checkedAt: string };

export async function readContentQueue(sql: Sql, origin: string, status: string | null): Promise<ContentQueue> {
  // Bound each group independently so a burst of publications cannot bury failures.
  const rows = await sql<ContentRow>`
    with classified as (
      select id, created_at, case
        when status = 'published_simulation' or btrim(last_error) = 'simulation_mode' then null
        when status = 'published' or published_at is not null then 'published'
        when status = 'failed' or (status in ('approved','queued','scheduled') and btrim(last_error) <> '') then 'failed'
        when status in ('pending_review','pending_approval','draft','pending') then 'pending_review'
        when status in ('scheduled','queued') then 'scheduled'
        when status = 'approved' then 'approved'
      end as state
      from shop_social_posts
    ), ranked as (
      select id, state, row_number() over (partition by state order by created_at desc, id) as position
      from classified where state is not null and (${status}::text is null or state = ${status})
    )
    select p.id, p.shop_id, s.slug, s.niche, r.state, p.caption, p.asset_id, p.tile_id,
           p.collage_sheet_id, p.source_video_hash, p.seasonal_theme, p.scheduled_for, p.last_error,
           d.headline, p.channels, t.zernio_profile_ids ->> 0 as profile_id,
           (d.expires_at is null or d.expires_at >= greatest(now(), p.scheduled_for))
             and (p.scheduled_for >= date_trunc('day', now())
                  or (p.scheduled_for is null and d.expires_at >= now())) is true as relevant,
           array(select a.platform from shop_social_accounts a
                 where a.shop_id = p.shop_id and a.status = 'active'
                   and (a.token_expires_at is null or a.token_expires_at > now())
                   and (a.access_token <> '' or a.refresh_token <> '')) as connected
    from ranked r join shop_social_posts p on p.id = r.id
    left join shops s on s.id = p.shop_id
    left join tenants t on t.shop_id = p.shop_id
    left join local_demand_signals d on d.id = p.demand_signal_id
    where r.position <= 30
    order by p.created_at desc, p.id
  `;
  const accounts = rows.some((row) => row.profile_id)
    ? await connectedZernioChannels().catch(() => null) : null;
  return {
    items: rows.map((row) => contentItem(row, origin, accounts?.get(row.profile_id ?? ""))),
    checkedAt: new Date().toISOString(),
  };
}

/** Compare and update atomically. The normal gated publisher alone handles delivery. */
export async function decideContentPost(sql: Sql, action: ContentAction, postId: string, shopId: string) {
  const rows = await sql<{ status: string }>`
    update shop_social_posts
    set status = ${action === "reject" ? "rejected" : "approved"},
        last_error = case when ${action} = 'retry' then '' else last_error end
    where id = ${postId} and shop_id = ${shopId} and published_at is null
      and btrim(last_error) <> 'simulation_mode'
      and not (delivered @> '[{"ok":true}]'::jsonb)
      and (
        (${action} in ('approve','reject') and status in ('pending_review','pending_approval','draft','pending'))
        or (${action} = 'retry' and (status = 'failed'
          or (status in ('approved','queued','scheduled') and btrim(last_error) <> '')))
      )
    returning status
  `;
  return rows[0]?.status;
}
