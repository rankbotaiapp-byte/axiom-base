import { getSql } from "@/lib/db";
import { env } from "@/lib/env.server";
import { newId } from "@/lib/utils";
import { shopCity } from "./avatar";
import {
  assetPublishKey,
  extractProofAtoms,
  pickUnusedAssetUrl,
} from "./autopilot-caption.ts";
import { generateProofCaption } from "./autopilot-caption.server.ts";
import {
  gateAutopilotChannels,
  recentTileIdsFromUrls,
  selectAutopilotStill,
  socialPermissionsFromAccounts,
  webPermissionFromProfile,
  type ChannelPermission,
} from "./sheet-tiles.ts";
import { SOCIAL_PUBLISH_TARGETS } from "./autopilot-publish.ts";
import { loadRankedOwnerProofs, stampPortfolioUsed } from "./proof-portfolio.server";
import {
  applyWebPresencePreview,
  buildTenantPublishBundle,
  createLiveSocialAdapter,
  createSimulationSocialAdapter,
  livePublishCounted,
  mergeAutopilotWebPreview,
  isPublishStillUrl,
  pacificPublishDay,
  runPublishPlan,
  type PublishLedgerEntry,
  type SocialChannelAdapter,
  type SocialPublishIntent,
  type SocialPublishReceipt,
  type TenantPublishBundle,
} from "./autopilot-publish";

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

export async function publishApprovedAutopilotBundle(shop: PublishShop): Promise<{
  applied: boolean;
  receipts: SocialPublishReceipt[];
  detail: string;
}> {
  const city = shopCity(shop.address);
  const profile = parseProfile(shop.trade_profile);

  // Strict owner-permission gate runs before any content is generated.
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

  const used = await loadUsedAssetKeys(shop.id);
  const targetDay = pacificPublishDay();
  const candidates = await loadCandidateStills(shop, targetDay);
  const still = selectAutopilotStill({
    shopId: shop.id,
    niche: shop.niche,
    ownerPhotos: candidates,
    usedKeys: used,
    recentTileIds: await loadRecentTileIds(shop.id),
    daySeed: Math.floor(Date.now() / 86_400_000),
  });
  const stillUrl =
    still.url || pickUnusedAssetUrl(candidates, used, shop.id) || (isPublishStillUrl(shop.hero_image_url) ? shop.hero_image_url.trim() : "");
  const recent = await loadRecentCaptions(shop.id);
  let extras: string[] = [];
  try {
    const sql = await getSql();
    const plates = await sql<{ caption: string }>`
      select caption from portfolio_items where shop_id = ${shop.id} and caption is not null limit 12
    `;
    extras = plates.map((row) => row.caption);
  } catch {
    extras = [];
  }
  const atoms = extractProofAtoms(profile, extras);
  const proofAtom = atoms[0] ?? (still.source === "sheet_tile" ? still.tile.defaultHeadline : "");
  const { tradeCopyForNiche } = await import("../../config/AutopilotContentEngine.ts");
  const { tradeLabel } = tradeCopyForNiche(shop.niche);
  const bookUrl = `/${shop.slug}/book`;
  const generated = await generateProofCaption(
    { shopName: shop.name, city, tradeLabel, proofAtom, bookUrl },
    recent,
  );
  const bundle = buildTenantPublishBundle({
    shopId: shop.id,
    slug: shop.slug,
    shopName: shop.name,
    niche: shop.niche,
    city,
    stillUrl,
    motionUrl: shop.hero_video_url,
    proofAtom,
    recentCaptions: recent,
    targets: gate.allowed,
  });
  if (!generated.ok || bundle.rejectReason === "queued_needs_copy") {
    await persistNeedsCopy(shop, stillUrl, generated.ok ? generated.caption : "");
    return {
      applied: false,
      receipts: [],
      detail: "queued_needs_copy",
    };
  }
  bundle.copy.caption = generated.caption;
  const ledger = await loadLedger(shop.id);
  const { parseSocialPublishMode, socialLivePublishAllowed } = await import("./social-publish-mode.ts");
  const socialMode = parseSocialPublishMode(env("SOCIAL_PUBLISH_MODE"));
  let engineArmed: { cronEnabled: boolean; paused: boolean } | null = null;
  try {
    const sql = await getSql();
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
  let adapter: SocialChannelAdapter = createSimulationSocialAdapter();
  if (live) {
    const { publishSocialPostForShop, persistSocialDelivery } = await import("./social-publish.server");
    const allowed = new Set<string>(gate.allowed);
    const active = new Set(
      accounts
        .filter((row) => row.status === "active")
        .map((row) => (row.platform === "gbp" ? "google_business" : row.platform))
        .filter((target) => allowed.has(target)),
    );
    adapter = createLiveSocialAdapter({
      activeTargets: active,
      post: async (intent: SocialPublishIntent) => {
        const channel =
          intent.target === "google_business" ? "gbp" : intent.target === "web_storefront" ? "" : intent.target;
        if (!channel) {
          return {
            target: intent.target,
            status: "queued",
            idempotencyKey: intent.bundle.idempotencyKey,
            detail: "Web presence is applied in-app.",
            recordedAt: new Date().toISOString(),
          };
        }
        const postId = newId("soc");
        const sql = await getSql();
        await sql`
          insert into shop_social_posts (id, shop_id, asset_id, caption, channels, status, created_at)
          values (
            ${postId},
            ${shop.id},
            ${intent.bundle.asset.stillUrl || null},
            ${intent.bundle.copy.caption},
            ${JSON.stringify([channel])},
            ${"queued"},
            now()
          )
        `.catch(() => undefined);
        const result = await publishSocialPostForShop({
          shopId: shop.id,
          postId,
          caption: intent.bundle.copy.caption,
          channels: [channel],
          assetId: intent.bundle.asset.stillUrl,
        });
        await persistSocialDelivery(postId, shop.id, result).catch(() => undefined);
        const ok = result.delivered.some((row) => row.ok);
        return {
          target: intent.target,
          status: ok ? "published" : "skipped",
          idempotencyKey: intent.bundle.idempotencyKey,
          detail: ok ? `Published to ${channel}.` : result.lastError || "Live publish did not deliver.",
          recordedAt: new Date().toISOString(),
          payload: intent.payload,
        };
      },
    });
  }
  const plan = await runPublishPlan({
    bundle,
    adapter,
    ledger,
    branding: { shopName: shop.name },
    connectedChannels: new Set(gate.allowed),
    postDateLocal: pacificPublishDay(),
  });
  await persistPublish(shop, bundle, plan.receipts, plan.ledger).catch(() => undefined);
  const publishedLive = livePublishCounted(plan.receipts, adapter.mode);
  const webApplied = plan.web.preview.applied && bundle.targets.includes("web_storefront");
  const applied = webApplied || publishedLive;
  return {
    applied,
    receipts: plan.receipts,
    detail: publishedLive
      ? `Published live to Graph/GBP. Web preview ${webApplied ? "updated" : "held"}.`
      : adapter.mode === "simulation"
        ? `Simulation only — no Graph/GBP call. Web preview ${webApplied ? "updated" : "held"}.`
        : bundle.rejectReason || plan.web.preview.skippedReason || "Publish skipped.",
  };
}
