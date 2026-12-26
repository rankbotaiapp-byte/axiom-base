import { getSql } from "@/lib/db";
import { env } from "@/lib/env.server";
import { newId } from "@/lib/utils";
import { shopCity } from "./avatar";
import { assetPublishKey } from "./autopilot-caption.ts";
import {
  gateAutopilotChannels,
  recentTileIdsFromUrls,
  socialPermissionsFromAccounts,
  webPermissionFromProfile,
  type ChannelPermission,
} from "./sheet-tiles.ts";
import { SOCIAL_PUBLISH_TARGETS } from "./autopilot-publish.ts";
import { loadRankedOwnerProofs, stampPortfolioUsed } from "./proof-portfolio.server";
import {
  applyWebPresencePreview,
  buildTenantPublishBundle,
  mergeAutopilotWebPreview,
  isPublishStillUrl,
  pacificPublishDay,
  type PublishLedgerEntry,
  type SocialPublishReceipt,
  type SocialPublishTarget,
  type TenantPublishBundle,
} from "./autopilot-publish";

function publishTargetForChannel(channel: string): SocialPublishTarget {
  if (channel === "gbp") return "google_business";
  if (channel === "facebook" || channel === "instagram" || channel === "web_storefront") return channel;
  return "facebook";
}

type PublishShop = {
  id: string;
  slug: string;
  name: string;
  niche: string;
  address: string;
  hero_image_url: string;
  hero_video_url: string | null;
  trade_profile: string | null;
};

function parseProfile(raw: string | null): Record<string, unknown> {
  try {
    const parsed = raw ? JSON.parse(raw) : {};
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
  } catch {
    /* ignore */
  }
  return {};
}

async function loadUsedAssetKeys(shopId: string): Promise<Set<string>> {
  const keys = new Set<string>();
  try {
    const sql = await getSql();
    const rows = await sql<{ asset_key: string; still_url?: string }>`
      select asset_key, still_url from shop_publish_assets where shop_id = ${shopId}
    `;
    for (const row of rows) {
      if (row.asset_key) keys.add(row.asset_key);
      else if (row.still_url) keys.add(assetPublishKey(shopId, row.still_url));
    }
    const posts = await sql<{ asset_id: string | null }>`
      select asset_id from shop_social_posts
      where shop_id = ${shopId} and status in ('published', 'queued', 'approved', 'simulated')
    `;
    for (const row of posts) {
      if (row.asset_id) keys.add(assetPublishKey(shopId, row.asset_id));
    }
  } catch {
    /* tables may be missing on older snapshots */
  }
  return keys;
}

async function loadLedger(shopId: string): Promise<PublishLedgerEntry[]> {
  try {
    const sql = await getSql();
    const rows = await sql<{ payload: unknown }>`
      select payload from shop_events
      where shop_id = ${shopId} and type = ${"autopilot_publish"}
      order by created_at desc
      limit 80
    `;
    const ledger: PublishLedgerEntry[] = [];
    for (const row of rows) {
      const payload = row.payload && typeof row.payload === "object" ? (row.payload as Record<string, unknown>) : {};
      const entries = Array.isArray(payload.ledger) ? payload.ledger : [];
      for (const item of entries) {
        if (!item || typeof item !== "object") continue;
        const entry = item as PublishLedgerEntry;
        if (entry.shopId === shopId && entry.key && entry.target) ledger.push(entry);
      }
    }
    const assets = await sql<{ asset_key: string; last_posted_at: string }>`
      select asset_key, last_posted_at from shop_publish_assets where shop_id = ${shopId}
    `;
    for (const row of assets) {
      ledger.push({
        key: `${row.asset_key}|web_storefront`,
        shopId,
        target: "web_storefront",
        day: "1970-01-01",
        status: "published",
      });
    }
    return ledger;
  } catch {
    return [];
  }
}

async function loadCandidateStills(shop: PublishShop, targetDay = pacificPublishDay()): Promise<string[]> {
  const urls: string[] = [];
  try {
    const ranked = await loadRankedOwnerProofs(shop.id, targetDay);
    for (const url of ranked) {
      if (isPublishStillUrl(url)) urls.push(url.trim());
    }
  } catch {
    /* portfolio optional */
  }
  if (isPublishStillUrl(shop.hero_image_url)) urls.push(shop.hero_image_url.trim());
  return [...new Set(urls)];
}

/** Sheet tiles this shop posted, most-recent-first (drives anti-repeat rotation). */
async function loadRecentTileIds(shopId: string): Promise<string[]> {
  try {
    const sql = await getSql();
    const rows = await sql<{ still_url: string }>`
      select still_url from shop_publish_assets
      where shop_id = ${shopId} and still_url like ${"/media/sheets/%"}
      order by last_posted_at desc
      limit 64
    `;
    return recentTileIdsFromUrls(rows.map((row) => row.still_url));
  } catch {
    return [];
  }
}

async function loadRecentCaptions(shopId: string): Promise<string[]> {
  try {
    const sql = await getSql();
    const rows = await sql<{ caption: string }>`
      select caption from shop_social_posts
      where shop_id = ${shopId}
      order by created_at desc
      limit 20
    `;
    return rows.map((row) => row.caption).filter(Boolean);
  } catch {
    return [];
  }
}

async function rememberPublishedAsset(shopId: string, stillUrl: string): Promise<void> {
  const key = assetPublishKey(shopId, stillUrl);
  if (!stillUrl || !key.includes("|")) return;
  try {
    const sql = await getSql();
    await sql`
      insert into shop_publish_assets (shop_id, asset_key, still_url, first_posted_at, last_posted_at)
      values (${shopId}, ${key}, ${stillUrl}, now(), now())
      on conflict (shop_id, asset_key) do update set last_posted_at = now()
    `;
  } catch {
    /* unique table may be missing until migrate */
  }
}

async function persistNeedsCopy(shop: PublishShop, stillUrl: string, caption: string): Promise<void> {
  try {
    const sql = await getSql();
    await sql`
      insert into shop_social_posts (id, shop_id, asset_id, caption, channels, status, created_at)
      values (
        ${newId("soc")},
        ${shop.id},
        ${stillUrl || null},
        ${caption || "queued_needs_copy"},
        ${JSON.stringify(["facebook", "instagram", "gbp"])},
        ${"queued_needs_copy"},
        now()
      )
    `;
  } catch {
    /* status check may not include queued_needs_copy on older DBs */
  }
}

async function persistPublish(shop: PublishShop, bundle: TenantPublishBundle, receipts: SocialPublishReceipt[], ledger: PublishLedgerEntry[]) {
  const sql = await getSql();
  const profile = parseProfile(shop.trade_profile);
  const web = applyWebPresencePreview({
    branding: { shopName: shop.name },
    bundle,
  });
  // Web presence is only touched when the owner granted web_storefront to Autopilot.
  if (bundle.targets.includes("web_storefront")) {
    Object.assign(profile, mergeAutopilotWebPreview(profile, web.preview));
    try {
      await sql`update shops set trade_profile = ${JSON.stringify(profile)} where id = ${shop.id}`;
    } catch {
      /* trade_profile may be missing on older snapshots */
    }
  }
  try {
    await sql`
      insert into shop_events (id, shop_id, type, payload)
      values (
        ${newId("evt")},
        ${shop.id},
        ${"autopilot_publish"},
        ${JSON.stringify({ bundle, receipts, ledger, preview: web.preview })}
      )
    `;
  } catch {
    /* events table is optional */
  }
  const posted = receipts.some((row) => row.status === "published" || row.status === "queued" || row.status === "simulated");
  if (posted && bundle.asset.stillUrl) {
    await rememberPublishedAsset(shop.id, bundle.asset.stillUrl);
    await stampPortfolioUsed(shop.id, bundle.asset.stillUrl);
  }
}

function parseApprovedPostChannels(raw: string | null | undefined): string[] {
  try {
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return ["facebook", "instagram", "gbp"];
    return [...new Set(parsed.map((row) => String(row).toLowerCase().trim()).filter(Boolean))];
  } catch {
    return ["facebook", "instagram", "gbp"];
  }
}

function channelAllowedOnPost(channel: string, gateAllowed: string[]): boolean {
  const key = channel === "gbp" ? "google_business" : channel;
  return gateAllowed.includes(key);
}

export async function publishApprovedAutopilotBundle(shop: PublishShop): Promise<{
  applied: boolean;
  receipts: SocialPublishReceipt[];
  detail: string;
}> {
  const city = shopCity(shop.address);
  const profile = parseProfile(shop.trade_profile);

  const { loadShopSocialAccounts } = await import("./social-publish.server");
  const accounts = await loadShopSocialAccounts(shop.id).catch(() => []);
  const permissions: ChannelPermission[] = [
    ...[webPermissionFromProfile(profile)].filter((row): row is ChannelPermission => Boolean(row)),
    ...socialPermissionsFromAccounts(accounts),
  ];
  const gate = gateAutopilotChannels(SOCIAL_PUBLISH_TARGETS, permissions);
  if (!gate.allowed.length) {
    return {
      applied: false,
      receipts: [],
      detail: `blocked_no_owner_permission: ${gate.blocked.map((row) => `${row.target}=${row.reason}`).join(", ")}`,
    };
  }

  const sql = await getSql();
  const approved = await sql<{
    id: string;
    asset_id: string | null;
    caption: string;
    channels: string | null;
  }>`
    select id, asset_id, caption, channels::text as channels
    from shop_social_posts
    where shop_id = ${shop.id} and status = ${"approved"}
    order by created_at asc
    limit 1
  `.catch(() => []);
  if (!approved.length) {
    return { applied: false, receipts: [], detail: "no_approved_posts" };
  }

  const { parseSocialPublishMode, socialLivePublishAllowed } = await import("./social-publish-mode.ts");
  const socialMode = parseSocialPublishMode(env("SOCIAL_PUBLISH_MODE"));
  let engineArmed: { cronEnabled: boolean; paused: boolean } | null = null;
  try {
    const rows = await sql<{ cron_enabled: boolean; paused: boolean }>`
      select coalesce(cron_enabled, false) as cron_enabled, coalesce(paused, true) as paused
      from outbound_engine_state
      where id = ${"master"}
      limit 1
    `;
    const row = rows[0];
    if (row) engineArmed = { cronEnabled: row.cron_enabled === true, paused: row.paused === true };
  } catch {
    engineArmed = null;
  }
  const live = socialLivePublishAllowed(socialMode, engineArmed);

  const receipts: SocialPublishReceipt[] = [];
  let publishedLive = false;
  let webApplied = false;

  for (const post of approved) {
    const stillUrl = String(post.asset_id ?? "").trim();
    const caption = String(post.caption ?? "").trim();
    if (!stillUrl || !caption || !isPublishStillUrl(stillUrl)) continue;

    const requested = parseApprovedPostChannels(post.channels);
    const socialChannels = requested.filter(
      (channel) => channel !== "web" && channel !== "web_storefront" && channelAllowedOnPost(channel, gate.allowed),
    );

    if (gate.allowed.includes("web_storefront") && !webApplied) {
      const bundle = buildTenantPublishBundle({
        shopId: shop.id,
        slug: shop.slug,
        shopName: shop.name,
        niche: shop.niche,
        city,
        stillUrl,
        motionUrl: shop.hero_video_url,
        proofAtom: caption.slice(0, 120),
        recentCaptions: [],
        targets: ["web_storefront"],
      });
      bundle.copy.caption = caption;
      const web = applyWebPresencePreview({ branding: { shopName: shop.name }, bundle });
      const merged = mergeAutopilotWebPreview(profile, web.preview);
      try {
        await sql`update shops set trade_profile = ${JSON.stringify(merged)} where id = ${shop.id}`;
        webApplied = web.preview.applied;
      } catch {
        /* trade_profile optional */
      }
    }

    if (socialChannels.length > 0) {
      if (live) {
        const { publishSocialPostForShop, persistSocialDelivery } = await import("./social-publish.server");
        await sql`
          update shop_social_posts
          set status = ${"queued"}, last_error = ''
          where id = ${post.id} and shop_id = ${shop.id}
        `.catch(() => undefined);
        const result = await publishSocialPostForShop({
          shopId: shop.id,
          postId: post.id,
          caption,
          channels: socialChannels,
          assetId: stillUrl,
        });
        await persistSocialDelivery(post.id, shop.id, result).catch(() => undefined);
        const ok = result.delivered.some((row) => row.ok);
        if (ok) publishedLive = true;
        for (const row of result.delivered) {
          const target = publishTargetForChannel(row.channel);
          receipts.push({
            target,
            status: row.ok ? "published" : "skipped",
            idempotencyKey: `${post.id}|${target}`,
            detail: row.error || (row.ok ? `Published to ${row.channel}.` : "Publish skipped."),
            recordedAt: row.deliveredAt,
          });
        }
      } else {
        await sql`
          update shop_social_posts
          set status = ${"simulated"}, last_error = ${"awaiting_live_social_arm"}
          where id = ${post.id} and shop_id = ${shop.id}
        `.catch(() => undefined);
        for (const channel of socialChannels) {
          const target = publishTargetForChannel(channel);
          receipts.push({
            target,
            status: "simulated",
            idempotencyKey: `${post.id}|${target}`,
            detail: "Simulation only — approved owner post held for live arm.",
            recordedAt: new Date().toISOString(),
          });
        }
      }
    } else if (webApplied) {
      await sql`
        update shop_social_posts
        set status = ${"published"}, last_error = ''
        where id = ${post.id} and shop_id = ${shop.id}
      `.catch(() => undefined);
      receipts.push({
        target: "web_storefront",
        status: live ? "published" : "simulated",
        idempotencyKey: `${post.id}|web_storefront`,
        detail: "Owner-approved still applied to web storefront.",
        recordedAt: new Date().toISOString(),
      });
    } else {
      continue;
    }

    await rememberPublishedAsset(shop.id, stillUrl);
    await stampPortfolioUsed(shop.id, stillUrl);
    break;
  }

  const applied = publishedLive || webApplied;
  return {
    applied,
    receipts,
    detail: publishedLive
      ? `Published owner-approved post. Web preview ${webApplied ? "updated" : "held"}.`
      : webApplied
        ? "Web preview updated from owner-approved post."
        : approved.length
          ? live
            ? "No deliverable channels on approved posts."
            : "Approved posts recorded in simulation — no cron-generated publish."
          : "no_approved_posts",
  };
}
