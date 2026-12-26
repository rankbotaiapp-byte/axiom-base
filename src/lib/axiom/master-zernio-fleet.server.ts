import { getSql } from "@/lib/db";
import { assertMasterDesk, BusinessLookupError } from "@/lib/axiom/business-lookup.server";
import { decideContentPost, safePostError } from "./master-content-queue.server";
import {
  countFundedSocialTenants,
  listTenantZernioProfileLinks,
} from "@/lib/axiom/tenant-social-billing.server";
import {
  isFleetTrackedPlatform,
  isZernioApiKeyConfigured,
  listZernioAccountsForProfile,
  listZernioProfilesForFleet,
  zernioAccountIsHealthy,
  type ZernioRateLimitSnapshot,
} from "@/lib/zernio";
import { newId } from "@/lib/utils";
import { masterProofImageUrl } from "./proof-asset-url";

const QUEUE_LIMIT = 120;

export type ZernioFleetBanner = {
  level: "ok" | "warn" | "error";
  message: string;
};

export type ZernioFleetStatus = {
  apiKeyConfigured: boolean;
  banner: ZernioFleetBanner;
  profileCount: number;
  connectedAccounts: number;
  connectedByPlatform: Record<string, number>;
  disconnectedAlerts: Array<{
    profileId: string;
    tenantSlug: string | null;
    platform: string;
    accountId: string;
    reason: string;
  }>;
  rateLimit: ZernioRateLimitSnapshot;
  fundedSocialTenants: number;
  zernioError: string | null;
};

export type SocialFleetQueueRow = {
  id: string;
  shopId: string;
  shopSlug: string;
  caption: string;
  channels: string[];
  dbStatus: string;
  displayStatus: string;
  lastError: string;
  createdAt: string;
  publishedAt: string | null;
  scheduledFor: string | null;
  retryable: boolean;
  imageUrl: string | null;
};

export type MasterZernioFleetPayload = {
  status: ZernioFleetStatus;
  queue: SocialFleetQueueRow[];
};

function slugForProfile(
  profileId: string,
  links: Array<{ slug: string; profileIds: string[] }>,
  profileExternalId: string,
): string | null {
  const fromLink = links.find((row) => row.profileIds.includes(profileId));
  if (fromLink) return fromLink.slug;
  const ext = profileExternalId.trim().toLowerCase();
  if (!ext) return null;
  const fromExt = links.find((row) => row.slug.toLowerCase() === ext);
  return fromExt?.slug ?? null;
}

function disconnectedReason(platform: string, healthy: boolean): string {
  if (healthy) return "";
  return `Zernio reports ${platform} disconnected or invalid token`;
}

export function displaySocialPostQueueStatus(input: {
  status: string;
  lastError: string;
  publishedAt: string | Date | null;
}): string {
  const lastError = String(input.lastError ?? "").trim();
  const status = String(input.status ?? "");
  if (status === "published" || input.publishedAt) return "published";
  if (lastError === "simulation_mode") return "published_simulation";
  if (status === "failed" || (lastError && ["approved", "queued", "scheduled"].includes(status))) return "failed";
  return status || "unknown";
}

function parseChannels(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((row): row is string => typeof row === "string") : [];
  } catch {
    return [];
  }
}

export async function buildZernioFleetStatus(): Promise<ZernioFleetStatus> {
  const fundedSocialTenants = await countFundedSocialTenants();
  const links = await listTenantZernioProfileLinks();

  if (!isZernioApiKeyConfigured()) {
    return {
      apiKeyConfigured: false,
      banner: {
        level: "error",
        message: "ZERNIO_API_KEY is not set — fleet status is offline. Add the key in server env only.",
      },
      profileCount: links.reduce((n, row) => n + row.profileIds.length, 0),
      connectedAccounts: 0,
      connectedByPlatform: { facebook: 0, instagram: 0, googlebusiness: 0 },
      disconnectedAlerts: [],
      rateLimit: { remaining: null, limit: null, reset: null },
      fundedSocialTenants,
      zernioError: null,
    };
  }

  let profiles: Awaited<ReturnType<typeof listZernioProfilesForFleet>>["profiles"] = [];
  let rateLimit: ZernioRateLimitSnapshot = { remaining: null, limit: null, reset: null };
  let zernioError: string | null = null;

  try {
    const listed = await listZernioProfilesForFleet();
    profiles = listed.profiles;
    rateLimit = listed.rateLimit;
  } catch {
    zernioError = "Could not read profiles. Check account access or vendor availability.";
  }

  const profileIds = new Set<string>();
  for (const row of profiles) profileIds.add(row.id);
  for (const link of links) {
    for (const id of link.profileIds) profileIds.add(id);
  }

  const connectedByPlatform: Record<string, number> = {
    facebook: 0,
    instagram: 0,
    googlebusiness: 0,
  };
  const disconnectedAlerts: ZernioFleetStatus["disconnectedAlerts"] = [];
  let connectedAccounts = 0;

  const profileMeta = new Map(profiles.map((row) => [row.id, row]));

  for (const profileId of profileIds) {
    const meta = profileMeta.get(profileId);
    const tenantSlug = slugForProfile(profileId, links, meta?.externalId ?? "");
    let accounts: Awaited<ReturnType<typeof listZernioAccountsForProfile>> = [];
    try {
      accounts = await listZernioAccountsForProfile(profileId);
    } catch {
      disconnectedAlerts.push({
        profileId,
        tenantSlug,
        platform: "all",
        accountId: "",
        reason: "Could not read account status.",
      });
      continue;
    }

    for (const account of accounts) {
      const platform = String(account.platform ?? "").toLowerCase();
      if (!isFleetTrackedPlatform(platform)) continue;
      const healthy = zernioAccountIsHealthy(account);
      if (healthy) {
        connectedAccounts += 1;
        connectedByPlatform[platform] = (connectedByPlatform[platform] ?? 0) + 1;
      } else {
        disconnectedAlerts.push({
          profileId,
          tenantSlug,
          platform,
          accountId: String(account._id ?? ""),
          reason: disconnectedReason(platform, healthy),
        });
      }
    }
  }

  let banner: ZernioFleetBanner;
  if (zernioError) {
    banner = { level: "error", message: `Zernio API error — ${zernioError}` };
  } else if (disconnectedAlerts.length > 0) {
    banner = {
      level: "warn",
      message: `${disconnectedAlerts.length} disconnected or invalid token alert(s) across the fleet.`,
    };
  } else {
    banner = { level: "ok", message: "Zernio fleet healthy — master monitor only; live publish still gated by guardrails." };
  }

  return {
    apiKeyConfigured: true,
    banner,
    profileCount: profileIds.size,
    connectedAccounts,
    connectedByPlatform,
    disconnectedAlerts,
    rateLimit,
    fundedSocialTenants,
    zernioError,
  };
}

export async function listSocialFleetQueue(): Promise<SocialFleetQueueRow[]> {
  const sql = await getSql();
  const rows = await sql<{
    id: string;
    shop_id: string;
    shop_slug: string | null;
    caption: string;
    channels: string;
    status: string;
    last_error: string;
    created_at: string | Date;
    published_at: string | Date | null;
    scheduled_for: string | Date | null;
    asset_id: string | null;
  }>`
    select p.id, p.shop_id, s.slug as shop_slug, p.caption, p.channels, p.status,
           coalesce(p.last_error, '') as last_error, p.created_at, p.published_at, p.scheduled_for,
           p.asset_id
    from shop_social_posts p
    left join shops s on s.id = p.shop_id
    where p.status in (
      ${"pending_approval"}, ${"approved"}, ${"queued"}, ${"queued_needs_copy"},
      ${"published"}, ${"failed"}, ${"draft"}
    )
      or (coalesce(p.last_error, '') <> '' and p.status <> ${"published"})
    order by p.created_at desc
    limit ${QUEUE_LIMIT}
  `.catch(() => []);

  return rows.map((row) => {
    const dbStatus = row.status;
    const lastError = String(row.last_error ?? "");
    const displayStatus = displaySocialPostQueueStatus({
      status: dbStatus,
      lastError,
      publishedAt: row.published_at,
    });
    return {
      id: row.id,
      shopId: row.shop_id,
      shopSlug: row.shop_slug ?? "—",
      caption: row.caption.slice(0, 120),
      channels: parseChannels(row.channels),
      dbStatus,
      displayStatus,
      lastError: safePostError(lastError),
      createdAt: String(row.created_at),
      publishedAt: row.published_at ? String(row.published_at) : null,
      scheduledFor: row.scheduled_for ? String(row.scheduled_for) : null,
      retryable: displayStatus === "failed",
      imageUrl: masterProofImageUrl(row.asset_id, "") || (row.asset_id && /^https:\/\//i.test(row.asset_id) ? row.asset_id : row.asset_id?.startsWith("/") ? row.asset_id : null),
    };
  });
}

export async function readMasterZernioFleet(request: Request): Promise<MasterZernioFleetPayload> {
  await assertMasterDesk(request);
  const [status, queue] = await Promise.all([buildZernioFleetStatus(), listSocialFleetQueue()]);
  return { status, queue };
}

export async function retryFailedSocialPost(
  request: Request,
  input: { postId: string; shopId: string },
): Promise<void> {
  await assertMasterDesk(request);
  const postId = input.postId.trim();
  const shopId = input.shopId.trim();
  if (!postId || !shopId) throw new Error("postId and shopId are required");

  if (!await decideContentPost(await getSql(), "retry", postId, shopId)) {
    throw new BusinessLookupError(409, "Post not found or no longer retryable.");
  }
}

export async function logZernioWebhookEvent(eventType: string, payload: Record<string, unknown>): Promise<void> {
  const sql = await getSql();
  await sql`
    insert into axiom_dead_letters (id, source, reason, payload)
    values (
      ${newId("zdl")},
      ${"zernio"},
      ${eventType.slice(0, 200)},
      ${JSON.stringify(payload)}::jsonb
    )
  `.catch((err) => {
    console.error("[zernio-webhook] dead letter insert failed", err instanceof Error ? err.message : err);
  });
}
