import { getSql } from "@/lib/db";
import { env } from "@/lib/env.server";
import { newId } from "@/lib/utils";
import { resolvePublicAppOrigin } from "./public-app-url";
import {
  defaultAutopilotChannels,
  facebookTokenNeedsRefresh,
  mergeDeliveries,
  parseDeliveredJson,
  parsePublishPlatforms,
  publicMediaUrl,
  tokenNeedsRefresh,
  oauthExpiresWithinDays,
  isExpiredOAuthError,
  type GbpLocalPostPayload,
  type GraphFeedPayload,
  type InstagramMediaPayload,
  type PublishPlatform,
  type SocialDelivery,
} from "./social-publish.ts";
import { shopMediaPath } from "./media-slots";
import { composeSocialPublishJob } from "./autopilot-content.ts";
import { calendarPublishIdempotencyKey } from "./autopilot-publish.ts";
import {
  fetchPublishWithRetry,
  graphApiJson,
  publishFacebookLive,
  publishGbpLive,
  publishInstagramLive,
  type LiveSocialAccount,
} from "./social-graph-live.ts";

const GRAPH = "https://graph.facebook.com/v21.0";

export type SocialAccountRow = {
  id: string;
  shop_id: string;
  platform: PublishPlatform;
  page_id: string;
  ig_user_id: string;
  gbp_account_id: string;
  gbp_location_id: string;
  access_token: string;
  refresh_token: string;
  token_expires_at: string | Date | null;
  token_refreshed_at: string | Date | null;
  status: "active" | "needs_reauth" | "revoked";
  scopes: string;
  /** Owner consent flags live here: { owner_granted, autopilot_enabled }. Absent = blocked for Autopilot. */
  meta?: unknown;
};

type PostRow = {
  id: string;
  shop_id: string;
  asset_id: string | null;
  caption: string;
  channels: string;
  status: string;
  delivered: unknown;
  scheduled_for: string | Date | null;
};

function missingRelation(err: unknown, table: string): boolean {
  const message = err instanceof Error ? err.message : "";
  return new RegExp(table, "i").test(message) && /does not exist|undefined table/i.test(message);
}

async function graphJson(res: Response, label: string): Promise<Record<string, unknown>> {
  return graphApiJson(res, label);
}

function toLiveAccount(account: SocialAccountRow): LiveSocialAccount {
  return {
    shop_id: account.shop_id,
    platform: account.platform,
    page_id: account.page_id,
    ig_user_id: account.ig_user_id,
    gbp_account_id: account.gbp_account_id,
    gbp_location_id: account.gbp_location_id,
    access_token: account.access_token,
    refresh_token: account.refresh_token,
  };
}

function supabaseRest(): { url: string; key: string } | null {
  const url = (env("SUPABASE_URL") || env("NEXT_PUBLIC_SUPABASE_URL") || env("VITE_SUPABASE_URL") || "").replace(/\/$/, "");
  const key =
    env("SUPABASE_SERVICE_ROLE_KEY") ||
    env("SUPABASE_SERVICE_KEY") ||
    env("SUPABASE_ANON_KEY") ||
    env("VITE_SUPABASE_ANON_KEY") ||
    env("NEXT_PUBLIC_SUPABASE_ANON_KEY") ||
    "";
  if (!url || !key) return null;
  return { url, key };
}

function envSocialAccounts(shopId: string): SocialAccountRow[] {
  const rows: SocialAccountRow[] = [];
  const fbToken = env("FACEBOOK_PAGE_ACCESS_TOKEN") || env("META_PAGE_ACCESS_TOKEN");
  const pageId = env("FACEBOOK_PAGE_ID") || env("META_PAGE_ID") || "";
  const igUserId = env("INSTAGRAM_USER_ID") || env("IG_USER_ID") || "";
  if (fbToken && pageId) {
    rows.push({
      id: `env_fb_${shopId}`,
      shop_id: shopId,
      platform: "facebook",
      page_id: pageId,
      ig_user_id: igUserId,
      gbp_account_id: "",
      gbp_location_id: "",
      access_token: fbToken,
      refresh_token: "",
      token_expires_at: null,
      token_refreshed_at: null,
      status: "active",
      scopes: "pages_manage_posts",
    });
    if (igUserId) {
      rows.push({
        id: `env_ig_${shopId}`,
        shop_id: shopId,
        platform: "instagram",
        page_id: pageId,
        ig_user_id: igUserId,
        gbp_account_id: "",
        gbp_location_id: "",
        access_token: fbToken,
        refresh_token: "",
        token_expires_at: null,
        token_refreshed_at: null,
        status: "active",
        scopes: "instagram_content_publish",
      });
    }
  }
  const gbpRefresh = env("GOOGLE_REFRESH_TOKEN") || env("GBP_REFRESH_TOKEN") || "";
  const gbpAccount = env("GBP_ACCOUNT_ID") || "";
  const gbpLocation = env("GBP_LOCATION_ID") || "";
  if (gbpRefresh && gbpAccount && gbpLocation) {
    rows.push({
      id: `env_gbp_${shopId}`,
      shop_id: shopId,
      platform: "gbp",
      page_id: "",
      ig_user_id: "",
      gbp_account_id: gbpAccount,
      gbp_location_id: gbpLocation,
      access_token: env("GOOGLE_ACCESS_TOKEN") || "",
      refresh_token: gbpRefresh,
      token_expires_at: new Date(0).toISOString(),
      token_refreshed_at: null,
      status: "active",
      scopes: "https://www.googleapis.com/auth/business.manage",
    });
  }
  return rows;
}

function asAccountRow(row: Record<string, unknown>, shopId: string): SocialAccountRow | null {
  const platform = row.platform;
  if (platform !== "facebook" && platform !== "instagram" && platform !== "gbp") return null;
  const access = String(row.access_token ?? "").trim();
  if (!access && !String(row.refresh_token ?? "").trim()) return null;
  return {
    id: String(row.id ?? `${platform}_${shopId}`),
    shop_id: String(row.shop_id ?? shopId),
    platform,
    page_id: String(row.page_id ?? ""),
    ig_user_id: String(row.ig_user_id ?? ""),
    gbp_account_id: String(row.gbp_account_id ?? ""),
    gbp_location_id: String(row.gbp_location_id ?? ""),
    access_token: access,
    refresh_token: String(row.refresh_token ?? ""),
    token_expires_at: (row.token_expires_at as string | null) ?? null,
    token_refreshed_at: (row.token_refreshed_at as string | null) ?? null,
    status: row.status === "needs_reauth" || row.status === "revoked" ? row.status : "active",
    scopes: String(row.scopes ?? ""),
    meta: row.meta ?? {},
  };
}

async function loadAccountsFromSupabase(shopId: string): Promise<SocialAccountRow[]> {
  const rest = supabaseRest();
  if (!rest) return [];
  try {
    const res = await fetch(
      `${rest.url}/rest/v1/shop_social_accounts?shop_id=eq.${encodeURIComponent(shopId)}&status=neq.revoked&select=*`,
      {
        headers: {
          apikey: rest.key,
          authorization: `Bearer ${rest.key}`,
        },
        signal: AbortSignal.timeout(8000),
      },
    );
    if (!res.ok) return [];
    const rows = (await res.json()) as Record<string, unknown>[];
    return rows.map((row) => asAccountRow(row, shopId)).filter((row): row is SocialAccountRow => Boolean(row));
  } catch {
    return [];
  }
}

async function loadDueAccountsFromSupabase(): Promise<SocialAccountRow[]> {
  const rest = supabaseRest();
  if (!rest) return [];
  try {
    const res = await fetch(
      `${rest.url}/rest/v1/shop_social_accounts?status=in.(active,needs_reauth)&select=*&limit=40`,
      {
        headers: {
          apikey: rest.key,
          authorization: `Bearer ${rest.key}`,
        },
        signal: AbortSignal.timeout(8000),
      },
    );
    if (!res.ok) return [];
    const rows = (await res.json()) as Record<string, unknown>[];
    return rows
      .map((row) => asAccountRow(row, String(row.shop_id ?? "")))
      .filter((row): row is SocialAccountRow => Boolean(row));
  } catch {
    return [];
  }
}

async function persistAccountToSupabase(account: SocialAccountRow): Promise<void> {
  const rest = supabaseRest();
  if (!rest) return;
  await fetch(`${rest.url}/rest/v1/shop_social_accounts?on_conflict=shop_id,platform`, {
    method: "POST",
    headers: {
      apikey: rest.key,
      authorization: `Bearer ${rest.key}`,
      "content-type": "application/json",
      prefer: "resolution=merge-duplicates,return=minimal",
    },
    body: JSON.stringify({
      id: account.id,
      shop_id: account.shop_id,
      platform: account.platform,
      page_id: account.page_id,
      ig_user_id: account.ig_user_id,
      gbp_account_id: account.gbp_account_id,
      gbp_location_id: account.gbp_location_id,
      access_token: account.access_token,
      refresh_token: account.refresh_token,
      token_expires_at: account.token_expires_at,
      token_refreshed_at: account.token_refreshed_at ?? new Date().toISOString(),
      status: account.status,
      scopes: account.scopes,
      updated_at: new Date().toISOString(),
    }),
    signal: AbortSignal.timeout(8000),
  }).catch(() => undefined);
}

export async function loadShopSocialAccounts(shopId: string): Promise<SocialAccountRow[]> {
  let rows: SocialAccountRow[] = [];
  try {
    const sql = await getSql();
    rows = await sql<SocialAccountRow>`
      select id, shop_id, platform, page_id, ig_user_id, gbp_account_id, gbp_location_id,
             access_token, refresh_token, token_expires_at, token_refreshed_at, status, scopes, meta
      from shop_social_accounts
      where shop_id = ${shopId} and status <> 'revoked'
    `;
  } catch (err) {
    if (!missingRelation(err, "shop_social_accounts")) throw err;
  }
  if (rows.length === 0) rows = await loadAccountsFromSupabase(shopId);
  if (rows.length === 0) rows = envSocialAccounts(shopId);
  return rows;
}

async function markNeedsReauth(account: SocialAccountRow, detail: string): Promise<void> {
  const sql = await getSql();
  const prev = account.status;
  await sql`
    update shop_social_accounts
    set status = ${"needs_reauth"},
        last_error = ${detail.slice(0, 400)},
        updated_at = now()
    where id = ${account.id}
  `.catch(async () => {
    await sql`
      update shop_social_accounts
      set status = ${"needs_reauth"}, updated_at = now()
      where id = ${account.id}
    `;
  });
  if (prev !== "needs_reauth" && !account.id.startsWith("env_")) {
    const { notifyOwnerOpsOnce } = await import("./notify.server");
    const { SOCIAL_REAUTH_COPY } = await import("./autopilot-caption.ts");
    await notifyOwnerOpsOnce(account.shop_id, SOCIAL_REAUTH_COPY).catch(() => undefined);
  }
}

async function persistTokens(
  account: SocialAccountRow,
  patch: { accessToken: string; refreshToken?: string; expiresIn?: number },
): Promise<SocialAccountRow> {
  const sql = await getSql();
  const expiresAt =
    patch.expiresIn === 0
      ? "2099-12-31T00:00:00.000Z"
      : typeof patch.expiresIn === "number" && patch.expiresIn > 0
        ? new Date(Date.now() + patch.expiresIn * 1000).toISOString()
        : null;
  const refresh = patch.refreshToken ?? account.refresh_token;
  const next: SocialAccountRow = {
    ...account,
    access_token: patch.accessToken,
    refresh_token: refresh,
    token_expires_at: expiresAt,
    token_refreshed_at: new Date().toISOString(),
    status: "active",
  };
  if (!account.id.startsWith("env_")) {
    await sql`
      update shop_social_accounts
      set access_token = ${patch.accessToken},
          refresh_token = ${refresh},
          token_expires_at = ${expiresAt},
          token_refreshed_at = now(),
          status = ${"active"},
          updated_at = now()
      where id = ${account.id}
    `.catch(() => undefined);
  }
  await persistAccountToSupabase(next);
  return next;
}

async function exchangeMetaUserToken(account: SocialAccountRow, clientId: string, clientSecret: string): Promise<{
  accessToken: string;
  expiresIn: number;
}> {
  const grant = account.platform === "instagram" ? "ig_refresh_token" : "fb_exchange_token";
  const url = new URL(`${GRAPH}/oauth/access_token`);
  url.searchParams.set("grant_type", grant);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("client_secret", clientSecret);
  if (grant === "ig_refresh_token") url.searchParams.set("access_token", account.access_token);
  else url.searchParams.set("fb_exchange_token", account.access_token);
  const res = await fetch(url, { signal: AbortSignal.timeout(12_000) });
  const body = await graphJson(res, "Meta token refresh");
  const accessToken = String(body.access_token ?? "").trim();
  if (!accessToken) throw new Error("Meta did not return a refreshed token");
  const expiresIn = Number(body.expires_in ?? 0);
  return {
    accessToken,
    expiresIn: Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : 60 * 24 * 60 * 60,
  };
}

async function exchangePageAccessToken(userToken: string, pageId: string): Promise<{ accessToken: string } | null> {
  if (!pageId) return null;
  const url = new URL(`${GRAPH}/me/accounts`);
  url.searchParams.set("access_token", userToken);
  const res = await fetch(url, { signal: AbortSignal.timeout(12_000) });
  const body = await graphJson(res, "Meta page accounts");
  const data = Array.isArray(body.data) ? body.data : [];
  for (const row of data) {
    if (!row || typeof row !== "object") continue;
    const rec = row as { id?: string; access_token?: string };
    if (String(rec.id ?? "") === pageId && rec.access_token) {
      return { accessToken: String(rec.access_token) };
    }
  }
  const first = data[0] as { access_token?: string } | undefined;
  if (first?.access_token) return { accessToken: String(first.access_token) };
  return null;
}

async function refreshFacebookToken(account: SocialAccountRow): Promise<SocialAccountRow> {
  const clientId = env("META_APP_ID") || env("FACEBOOK_APP_ID");
  const clientSecret = env("META_APP_SECRET") || env("FACEBOOK_APP_SECRET");
  if (!clientId || !clientSecret) {
    throw new Error("Meta app is not configured");
  }
  try {
    const exchanged = await exchangeMetaUserToken(account, clientId, clientSecret);
    if (account.platform === "facebook") {
      const page = await exchangePageAccessToken(exchanged.accessToken, account.page_id).catch(() => null);
      if (page?.accessToken) {
        return persistTokens(account, { accessToken: page.accessToken, expiresIn: 0 });
      }
    }
    return persistTokens(account, exchanged);
  } catch (err) {
    const detail = err instanceof Error ? err.message : "Meta token refresh failed";
    if (isExpiredOAuthError(detail) || /Meta app is not configured/i.test(detail)) {
      throw err;
    }
    throw err;
  }
}

async function refreshGoogleToken(account: SocialAccountRow): Promise<SocialAccountRow> {
  const clientId = env("GOOGLE_CLIENT_ID") || env("GBP_CLIENT_ID");
  const clientSecret = env("GOOGLE_CLIENT_SECRET") || env("GBP_CLIENT_SECRET");
  if (!clientId || !clientSecret) throw new Error("Google OAuth is not configured");
  if (!account.refresh_token) throw new Error("Google refresh token is missing");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: account.refresh_token,
      grant_type: "refresh_token",
    }),
    signal: AbortSignal.timeout(12_000),
  });
  const body = await graphJson(res, "Google token refresh");
  const accessToken = String(body.access_token ?? "").trim();
  if (!accessToken) throw new Error("Google did not return an access token");
  const expiresIn = Number(body.expires_in ?? 3600);
  return persistTokens(account, {
    accessToken,
    refreshToken: String(body.refresh_token ?? account.refresh_token),
    expiresIn: Number.isFinite(expiresIn) ? expiresIn : 3600,
  });
}

/** Silent re-auth: refresh before Graph/GBP calls. Marks needs_reauth only after refresh fails. */
export async function ensureFreshSocialToken(account: SocialAccountRow): Promise<SocialAccountRow> {
  if (account.status === "revoked") throw new Error("Social account was revoked");
  try {
    if (account.platform === "gbp") {
      if (tokenNeedsRefresh(account.token_expires_at) || !account.access_token) {
        return await refreshGoogleToken(account);
      }
      return account;
    }
    if (facebookTokenNeedsRefresh(account.token_expires_at) || account.status === "needs_reauth") {
      return await refreshFacebookToken(account);
    }
    return account;
  } catch (err) {
    const detail = err instanceof Error ? err.message : "Token refresh failed";
    await markNeedsReauth(account, detail);
    throw err;
  }
}

export async function refreshExpiringSocialTokens(): Promise<{ refreshed: number; failed: number }> {
  let accounts: SocialAccountRow[] = [];
  try {
    const sql = await getSql();
    accounts = await sql<SocialAccountRow>`
      select id, shop_id, platform, page_id, ig_user_id, gbp_account_id, gbp_location_id,
             access_token, refresh_token, token_expires_at, token_refreshed_at, status, scopes
      from shop_social_accounts
      where status in ('active', 'needs_reauth')
      limit 40
    `;
  } catch (err) {
    if (!missingRelation(err, "shop_social_accounts")) throw err;
  }
  if (accounts.length === 0) {
    accounts = await loadDueAccountsFromSupabase();
  }
  let refreshed = 0;
  let failed = 0;
  for (const account of accounts) {
    const due =
      account.platform === "gbp"
        ? tokenNeedsRefresh(account.token_expires_at) || !account.access_token || account.status === "needs_reauth"
        : facebookTokenNeedsRefresh(account.token_expires_at) || account.status === "needs_reauth";
    if (!due) continue;
    try {
      await ensureFreshSocialToken(account);
      refreshed += 1;
    } catch {
      failed += 1;
    }
  }
  return { refreshed, failed };
}

async function publishFacebook(account: SocialAccountRow, payload: GraphFeedPayload): Promise<string> {
  const live = await ensureFreshSocialToken(account);
  return publishFacebookLive({ ...toLiveAccount(live), access_token: live.access_token }, payload);
}

async function publishInstagram(account: SocialAccountRow, payload: InstagramMediaPayload): Promise<string> {
  const live = await ensureFreshSocialToken(account);
  return publishInstagramLive({ ...toLiveAccount(live), access_token: live.access_token }, payload);
}

async function publishGbp(account: SocialAccountRow, payload: GbpLocalPostPayload): Promise<string> {
  const live = await ensureFreshSocialToken(account);
  return publishGbpLive({ ...toLiveAccount(live), access_token: live.access_token }, payload);
}

async function imageUrlForPost(origin: string, assetId: string | null): Promise<string> {
  if (assetId && /^med_[a-zA-Z0-9]+$/.test(assetId)) {
    return publicMediaUrl(origin, shopMediaPath(assetId, Date.now()));
  }
  if (
    assetId &&
    (assetId.startsWith("/media/") ||
      assetId.startsWith("/layout/") ||
      assetId.startsWith("/api/shop-media/") ||
      /^https:\/\//i.test(assetId))
  ) {
    return publicMediaUrl(origin, assetId);
  }
  return "";
}

async function stampOutgoingStill(
  imageUrl: string,
  slug: string,
  shop: {
    name: string;
    address: string;
    phone: string | null;
    license_number?: string | null;
    ad_tagline?: string | null;
    tagline?: string | null;
  },
  platform: PublishPlatform,
): Promise<string> {
  if (!/^https:\/\//i.test(imageUrl)) return imageUrl;
  try {
    const res = await fetch(imageUrl, { signal: AbortSignal.timeout(12_000) });
    if (!res.ok) return imageUrl;
    const bytes = Buffer.from(await res.arrayBuffer());
    const { applyAxiomBrandStamp } = await import("./brand-stamp.server.ts");
    const { shopCity } = await import("./avatar");
    const stamped = await applyAxiomBrandStamp({
      imageBuffer: bytes,
      shop: {
        name: shop.name,
        city: shopCity(shop.address || ""),
        phone: shop.phone,
        license_number: shop.license_number,
        ad_tagline: shop.ad_tagline || shop.tagline,
      },
      platform: platform === "gbp" ? "google_business" : platform,
    });
    const layout = await import("./storefront-layout.server");
    const shopSlug = slug || "shop";
    const jpeg = await (await import("sharp")).default(stamped.webp).jpeg({ quality: 88, mozjpeg: true }).toBuffer();
    const jpegStored = await layout.uploadPreparedJpegToStorage(shopSlug, jpeg, "stamp");
    if (jpegStored?.url) return jpegStored.url;
    const stored = await layout.uploadPreparedWebpToStorage(shopSlug, stamped.webp, "stamp");
    return stored?.url || imageUrl;
  } catch {
    return imageUrl;
  }
}

function postDateYmd(scheduled: string | Date | null | undefined): string {
  if (!scheduled) return "";
  const text = scheduled instanceof Date ? scheduled.toISOString() : String(scheduled);
  return text.slice(0, 10);
}

async function hasCalendarPublishKey(shopId: string, key: string): Promise<boolean> {
  if (!key) return false;
  try {
    const sql = await getSql();
    const events = await sql<{ payload: unknown }>`
      select payload from shop_events
      where shop_id = ${shopId} and type = ${"autopilot_publish"}
      order by created_at desc
      limit 80
    `;
    for (const row of events) {
      const payload = row.payload && typeof row.payload === "object" ? (row.payload as Record<string, unknown>) : {};
      const receipts = Array.isArray(payload.receipts) ? payload.receipts : [];
      for (const item of receipts) {
        if (!item || typeof item !== "object") continue;
        const rec = item as { idempotencyKey?: string; status?: string };
        if (rec.idempotencyKey === key && (rec.status === "published" || rec.status === "simulated")) return true;
      }
    }
    const posts = await sql<{ delivered: unknown }>`
      select delivered from shop_social_posts
      where shop_id = ${shopId} and delivered::text ilike ${`%${key.slice(0, 48)}%`}
      limit 12
    `.catch(() => [] as { delivered: unknown }[]);
    return posts.some((row) => JSON.stringify(row.delivered ?? "").includes(key));
  } catch {
    return false;
  }
}

export async function publishSocialPostForShop(input: {
  shopId: string;
  postId: string;
  caption: string;
  channels: unknown;
  assetId?: string | null;
  existing?: unknown;
  origin?: string;
  postDateLocal?: string;
}): Promise<{ delivered: SocialDelivery[]; pending: PublishPlatform[]; lastError: string }> {
  const { parseSocialPublishMode } = await import("./social-publish-mode.ts");
  if (parseSocialPublishMode(env("SOCIAL_PUBLISH_MODE")) !== "live") {
    const already = parseDeliveredJson(input.existing);
    return { delivered: already, pending: parsePublishPlatforms(input.channels), lastError: "simulation_mode" };
  }
  let slugForGuard = "";
  try {
    const sql = await getSql();
    const shops = await sql<{ slug: string }>`
      select slug from shops where id = ${input.shopId} limit 1
    `;
    slugForGuard = shops[0]?.slug ?? "";
  } catch {
    slugForGuard = "";
  }
  if (slugForGuard) {
    const { fetchPlatformGuardrails, fetchTenantSocialGate } = await import("./tenant-social-billing.server");
    const { tenantSocialFunded } = await import("@/lib/zernio-guards");
    const [tenantGate, platform] = await Promise.all([
      fetchTenantSocialGate(slugForGuard),
      fetchPlatformGuardrails(),
    ]);
    if (tenantGate && !tenantSocialFunded(tenantGate)) {
      const already = parseDeliveredJson(input.existing);
      return {
        delivered: already,
        pending: parsePublishPlatforms(input.channels),
        lastError: "social_trial_locked",
      };
    }
    if (tenantGate && tenantSocialFunded(tenantGate) && !platform.allowOutboundSocialPublish) {
      const already = parseDeliveredJson(input.existing);
      return {
        delivered: already,
        pending: parsePublishPlatforms(input.channels),
        lastError: "platform_publish_off",
      };
    }
    if (
      tenantGate &&
      tenantSocialFunded(tenantGate) &&
      platform.allowOutboundSocialPublish &&
      tenantGate.zernioProfileIds.length > 0 &&
      tenantGate.socialPostsUsedThisCycle < tenantGate.socialMonthlyPostQuota
    ) {
      const origin = input.origin || resolvePublicAppOrigin();
      const imageUrl = await imageUrlForPost(origin, input.assetId ?? null);
      const zernioAttempt = await import("@/lib/zernio")
        .then((mod) =>
          mod.tryZernioPublishForShopChannels({
            slug: slugForGuard,
            profileId: tenantGate.zernioProfileIds[0]!,
            caption: input.caption,
            channels: parsePublishPlatforms(input.channels),
            publishNow: true,
            imageUrl,
          }),
        )
        .catch(() => null);
      if (zernioAttempt?.ok) {
        const { parsePublishPlatforms } = await import("./social-publish.ts");
        const delivered = zernioAttempt.delivered.map((row) => ({
          channel: (parsePublishPlatforms([row.channel])[0] ?? row.channel) as import("./social-publish.ts").PublishPlatform,
          platformPostId: row.platformPostId ?? "",
          deliveredAt: row.deliveredAt ?? new Date().toISOString(),
          ok: row.ok,
          error: row.error,
        }));
        return {
          delivered,
          pending: parsePublishPlatforms(zernioAttempt.pending) as import("./social-publish.ts").PublishPlatform[],
          lastError: zernioAttempt.lastError,
        };
      }
    }
  }
  const wanted = parsePublishPlatforms(input.channels);
  const targets = wanted.length ? wanted : defaultAutopilotChannels();
  const already = parseDeliveredJson(input.existing);
  const remaining = targets.filter((channel) => !already.some((row) => row.channel === channel && row.ok));
  if (remaining.length === 0) {
    return { delivered: already, pending: [], lastError: "" };
  }
  const accounts = await loadShopSocialAccounts(input.shopId);
  const origin = input.origin || resolvePublicAppOrigin();
  const imageUrl = await imageUrlForPost(origin, input.assetId ?? null);
  let slug = "";
  let stampShop: {
    name: string;
    address: string;
    phone: string | null;
    license_number?: string | null;
    ad_tagline?: string | null;
    tagline?: string | null;
  } | null = null;
  try {
    const sql = await getSql();
    const shops = await sql<{
      slug: string;
      name: string;
      address: string;
      phone: string | null;
      license_number: string | null;
      ad_tagline: string | null;
      tagline: string | null;
    }>`
      select slug, name, address, phone, license_number, ad_tagline, tagline
      from shops where id = ${input.shopId} limit 1
    `;
    slug = shops[0]?.slug ?? "";
    stampShop = shops[0] ?? null;
  } catch {
    try {
      const sql = await getSql();
      const shops = await sql<{ slug: string; name: string; address: string; phone: string | null; tagline: string | null }>`
        select slug, name, address, phone, tagline from shops where id = ${input.shopId} limit 1
      `;
      slug = shops[0]?.slug ?? "";
      stampShop = shops[0] ?? null;
    } catch {
      slug = "";
    }
  }
  const link = publicMediaUrl(origin, slug ? `/t/${slug}` : "/");
  const permalink = /^https:\/\//i.test(link) ? link : origin;
  const facebook = accounts.find((row) => row.platform === "facebook");
  const instagram = accounts.find((row) => row.platform === "instagram");
  const gbp = accounts.find((row) => row.platform === "gbp");
  const job = composeSocialPublishJob({
    caption: input.caption,
    storefrontUrl: permalink,
    imageUrl: imageUrl || permalink,
    pageId: facebook?.page_id,
    igUserId: instagram?.ig_user_id,
    gbpAccountId: gbp?.gbp_account_id,
    gbpLocationId: gbp?.gbp_location_id,
  });
  const postDay = (input.postDateLocal || "").trim().slice(0, 10);
  const next: SocialDelivery[] = [];
  const errors: string[] = [];
  for (const channel of remaining) {
    const connected = accounts.some(
      (row) => row.platform === channel && row.status === "active" && (row.access_token || row.refresh_token),
    );
    if (!connected) {
      const detail = `${channel}: not in connected_channels`;
      errors.push(detail);
      next.push({
        channel,
        platformPostId: "",
        deliveredAt: new Date().toISOString(),
        ok: false,
        error: detail,
      });
      continue;
    }
  const idempotencyKey = postDay ? calendarPublishIdempotencyKey(input.shopId, postDay, channel) : "";
    if (idempotencyKey && (await hasCalendarPublishKey(input.shopId, idempotencyKey))) {
      errors.push(`${channel}: duplicate idempotency ${idempotencyKey}`);
      continue;
    }
    const account = accounts.find((row) => row.platform === channel && row.status === "active");
    if (!account) continue;
    try {
      let platformPostId = "";
      const stampedUrl = stampShop ? await stampOutgoingStill(imageUrl || permalink, slug, stampShop, channel) : imageUrl;
      const graphImage = stampedUrl || job.instagram.imageUrl;
      const { gateLiveSocialPublishMedia } = await import("./zernio-publish-adapter.ts");
      const mediaGate = gateLiveSocialPublishMedia(origin, graphImage);
      if ((channel === "instagram" || channel === "gbp") && !mediaGate.ok) {
        const detail = mediaGate.retryableError || "publish_media_blocked";
        errors.push(`${channel}: ${detail}`);
        next.push({
          channel,
          platformPostId: "",
          deliveredAt: new Date().toISOString(),
          ok: false,
          error: detail.slice(0, 240),
        });
        continue;
      }
      const publishImage = mediaGate.ok ? mediaGate.publishUrl : graphImage;
      if (channel === "facebook") platformPostId = await publishFacebook(account, job.facebook);
      else if (channel === "instagram") {
        platformPostId = await publishInstagram(account, { ...job.instagram, imageUrl: publishImage });
      } else platformPostId = await publishGbp(account, job.gbp);
      next.push({
        channel,
        platformPostId,
        deliveredAt: new Date().toISOString(),
        ok: true,
      });
    } catch (err) {
      const error = err instanceof Error ? err.message : "Publish failed";
      errors.push(`${channel}: ${error}`);
      next.push({
        channel,
        platformPostId: "",
        deliveredAt: new Date().toISOString(),
        ok: false,
        error: error.slice(0, 240),
      });
    }
  }
  const delivered = mergeDeliveries(already, next);
  const pending = targets.filter((channel) => !delivered.some((row) => row.channel === channel && row.ok));
  return { delivered, pending, lastError: errors.join("; ").slice(0, 400) };
}

export async function persistSocialDelivery(
  postId: string,
  shopId: string,
  result: { delivered: SocialDelivery[]; lastError: string },
): Promise<void> {
  const sql = await getSql();
  const published = result.delivered.some((row) => row.ok);
  try {
    await sql`
      update shop_social_posts
      set status = ${published ? "published" : "approved"},
          delivered = ${JSON.stringify(result.delivered)}::jsonb,
          published_at = ${published ? new Date().toISOString() : null},
          last_error = ${result.lastError}
      where id = ${postId} and shop_id = ${shopId}
    `;
  } catch (err) {
    if (missingRelation(err, "shop_social_posts")) {
      await persistDeliveryToSupabase(postId, shopId, result, published);
      return;
    }
    const message = err instanceof Error ? err.message : "";
    if (/delivered|published_at|last_error|jsonb/i.test(message)) {
      await sql`
        update shop_social_posts
        set status = ${published ? "published" : "approved"}
        where id = ${postId} and shop_id = ${shopId}
      `;
      await persistDeliveryToSupabase(postId, shopId, result, published);
      return;
    }
    throw err;
  }
  await persistDeliveryToSupabase(postId, shopId, result, published);
}

async function persistDeliveryToSupabase(
  postId: string,
  shopId: string,
  result: { delivered: SocialDelivery[]; lastError: string },
  published: boolean,
): Promise<void> {
  const rest = supabaseRest();
  if (!rest) return;
  await fetch(`${rest.url}/rest/v1/shop_social_posts?id=eq.${encodeURIComponent(postId)}&shop_id=eq.${encodeURIComponent(shopId)}`, {
    method: "PATCH",
    headers: {
      apikey: rest.key,
      authorization: `Bearer ${rest.key}`,
      "content-type": "application/json",
      prefer: "return=minimal",
    },
    body: JSON.stringify({
      status: published ? "published" : "approved",
      delivered: result.delivered,
      published_at: published ? new Date().toISOString() : null,
      last_error: result.lastError,
    }),
    signal: AbortSignal.timeout(8000),
  }).catch(() => undefined);
}

async function readOutboundEngineArmed(sql: Awaited<ReturnType<typeof getSql>>) {
  try {
    const rows = await sql<{ cron_enabled: boolean; paused: boolean }>`
      select coalesce(cron_enabled, false) as cron_enabled, coalesce(paused, true) as paused
      from outbound_engine_state
      where id = ${"master"}
      limit 1
    `;
    const row = rows[0];
    if (!row) return null;
    return { cronEnabled: row.cron_enabled === true, paused: row.paused === true };
  } catch {
    return null;
  }
}

export async function publishQueuedSocialPosts(limit = 12): Promise<{
  published: number;
  failed: number;
  deliveries: number;
}> {
  const { parseSocialPublishMode, socialLivePublishAllowed } = await import("./social-publish-mode.ts");
  const socialMode = parseSocialPublishMode(env("SOCIAL_PUBLISH_MODE"));
  let rows: PostRow[] = [];
  try {
    const sql = await getSql();
    if (!socialLivePublishAllowed(socialMode, await readOutboundEngineArmed(sql))) {
      return { published: 0, failed: 0, deliveries: 0 };
    }
    rows = await sql<PostRow & { approval_state?: string; media_qa_passed?: boolean }>`
      select id, shop_id, asset_id, caption, channels, status, delivered, scheduled_for,
             approval_state, media_qa_passed, ad_spend_cap_cents
      from shop_social_posts
      where status in ('queued', 'approved')
        and (
          coalesce(approval_state, 'approved') in ('approved', 'published')
          or (approval_state = 'draft' and media_qa_passed = true and status = 'approved')
        )
      order by created_at asc
      limit ${limit}
    `;
  } catch (err) {
    if (missingRelation(err, "shop_social_posts")) return { published: 0, failed: 0, deliveries: 0 };
    const message = err instanceof Error ? err.message : "";
    if (/delivered/i.test(message)) {
      const sql = await getSql();
      rows = await sql<PostRow>`
        select id, shop_id, asset_id, caption, channels, status
        from shop_social_posts
        where status in ('queued', 'approved')
        order by created_at asc
        limit ${limit}
      `;
    } else {
      throw err;
    }
  }
  let published = 0;
  let failed = 0;
  let deliveries = 0;
  const { evaluatePublishingApprovalGate, inferApprovalStateFromLegacyStatus, isApprovalState, socialPostChannelKind } =
    await import("./publishing-approval-gate.ts");
  for (const row of rows) {
    const rowMeta = row as PostRow & { approval_state?: string; media_qa_passed?: boolean; ad_spend_cap_cents?: number };
    const approvalState = isApprovalState(String(rowMeta.approval_state ?? ""))
      ? (rowMeta.approval_state as import("./publishing-approval-gate").ApprovalState)
      : inferApprovalStateFromLegacyStatus(row.status);
    const gate = evaluatePublishingApprovalGate({
      approvalState,
      mediaQaPassed: Boolean(rowMeta.media_qa_passed),
      channelKind: socialPostChannelKind(row.channels || "[]"),
      ownerApproved: approvalState === "approved",
      adSpendCapCents: Number(rowMeta.ad_spend_cap_cents) || 0,
      plannedSpendCents: Number(rowMeta.ad_spend_cap_cents) || 0,
    });
    if (!gate.ok) continue;

    const result = await publishSocialPostForShop({
      shopId: row.shop_id,
      postId: row.id,
      caption: row.caption,
      channels: row.channels,
      assetId: row.asset_id,
      existing: row.delivered,
      postDateLocal: postDateYmd(row.scheduled_for),
    }).catch((err: unknown) => ({
      delivered: parseDeliveredJson(row.delivered),
      pending: parsePublishPlatforms(row.channels),
      lastError: err instanceof Error ? err.message : "Publish failed",
    }));
    await persistSocialDelivery(row.id, row.shop_id, result);
    if (result.delivered.some((item) => item.ok)) published += 1;
    else if (result.lastError) failed += 1;
    deliveries += result.delivered.filter((item) => item.ok).length;
  }
  return { published, failed, deliveries };
}

export async function listSocialTokenAlerts(limit = 32): Promise<
  Array<{ shopId: string; slug: string; channel: string; expiresAt: string | null; status: string }>
> {
  const sql = await getSql();
  const rows = await sql<{
    shop_id: string;
    slug: string;
    platform: PublishPlatform;
    status: string;
    token_expires_at: string | Date | null;
    access_token: string;
  }>`
    select a.shop_id, s.slug, a.platform, a.status, a.token_expires_at, a.access_token
    from shop_social_accounts a
    join shops s on s.id = a.shop_id
    where a.status in ('active', 'needs_reauth')
    order by a.token_expires_at asc nulls first
    limit ${limit * 2}
  `.catch(() => []);
  const out: Array<{ shopId: string; slug: string; channel: string; expiresAt: string | null; status: string }> = [];
  for (const row of rows) {
    if (!(row.access_token ?? "").trim()) continue;
    if (!oauthExpiresWithinDays(row.token_expires_at, 7)) continue;
    out.push({
      shopId: row.shop_id,
      slug: row.slug,
      channel: row.platform === "gbp" ? "google_business" : row.platform,
      expiresAt: row.token_expires_at ? String(row.token_expires_at) : null,
      status: row.status,
    });
    if (out.length >= limit) break;
  }
  return out;
}

export async function upsertSocialAccount(input: {
  shopId: string;
  platform: PublishPlatform;
  accessToken: string;
  refreshToken?: string;
  expiresIn?: number;
  pageId?: string;
  igUserId?: string;
  gbpAccountId?: string;
  gbpLocationId?: string;
  scopes?: string;
}): Promise<void> {
  const sql = await getSql();
  const id = newId("socacc");
  const expiresAt =
    typeof input.expiresIn === "number" && input.expiresIn > 0
      ? new Date(Date.now() + input.expiresIn * 1000).toISOString()
      : null;
  await sql`
    insert into shop_social_accounts (
      id, shop_id, platform, page_id, ig_user_id, gbp_account_id, gbp_location_id,
      access_token, refresh_token, token_expires_at, token_refreshed_at, status, scopes, created_at, updated_at
    ) values (
      ${id}, ${input.shopId}, ${input.platform}, ${input.pageId ?? ""}, ${input.igUserId ?? ""},
      ${input.gbpAccountId ?? ""}, ${input.gbpLocationId ?? ""}, ${input.accessToken},
      ${input.refreshToken ?? ""}, ${expiresAt}, now(), ${"active"}, ${input.scopes ?? ""}, now(), now()
    )
    on conflict (shop_id, platform) do update set
      page_id = excluded.page_id,
      ig_user_id = excluded.ig_user_id,
      gbp_account_id = excluded.gbp_account_id,
      gbp_location_id = excluded.gbp_location_id,
      access_token = excluded.access_token,
      refresh_token = case when excluded.refresh_token <> '' then excluded.refresh_token else shop_social_accounts.refresh_token end,
      token_expires_at = excluded.token_expires_at,
      token_refreshed_at = now(),
      status = ${"active"},
      scopes = excluded.scopes,
      updated_at = now()
  `;
  await persistAccountToSupabase({
    id,
    shop_id: input.shopId,
    platform: input.platform,
    page_id: input.pageId ?? "",
    ig_user_id: input.igUserId ?? "",
    gbp_account_id: input.gbpAccountId ?? "",
    gbp_location_id: input.gbpLocationId ?? "",
    access_token: input.accessToken,
    refresh_token: input.refreshToken ?? "",
    token_expires_at: expiresAt,
    token_refreshed_at: new Date().toISOString(),
    status: "active",
    scopes: input.scopes ?? "",
  });
}
