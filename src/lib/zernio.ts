import type ZernioSdk from "@zernio/node";
import {
  evaluateZernioProfileConnect,
  evaluateZernioPublish,
  type ZernioGuardResult,
} from "@/lib/zernio-guards";
import {
  appendZernioProfileId,
  countFundedSocialTenants,
  fetchPlatformGuardrails,
  fetchTenantSocialGate,
  incrementSocialPostsUsed,
} from "@/lib/axiom/tenant-social-billing.server";

const ZERNIO_API = "https://zernio.com/api/v1";

function zernioApiKey(): string {
  const key = (process.env.ZERNIO_API_KEY || "").trim();
  if (!key) throw new Error("ZERNIO_API_KEY is not configured.");
  return key;
}

async function zernioClient(): Promise<InstanceType<typeof ZernioSdk>> {
  const { default: Zernio } = await import("@zernio/node");
  return new Zernio({ apiKey: zernioApiKey() });
}

async function zernioFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${ZERNIO_API}${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${zernioApiKey()}`,
      "content-type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`Zernio API ${res.status}: ${detail.slice(0, 240)}`);
  }
  return (await res.json()) as T;
}

export type ZernioConnectPlatform =
  | "facebook"
  | "instagram"
  | "twitter"
  | "linkedin"
  | "tiktok"
  | "youtube"
  | "threads"
  | "pinterest";

export type ZernioPublishPlatform = {
  platform: string;
  accountId: string;
};

function guardError(result: Extract<ZernioGuardResult, { allow: false }>): Error {
  const error = new Error(result.message);
  (error as Error & { code: string }).code = result.reason;
  return error;
}

/** Creates a Zernio profile for the tenant when platform + billing guardrails pass. */
export async function ensureZernioProfileForTenant(
  slug: string,
  name: string,
): Promise<{ profileId: string; created: boolean }> {
  const [tenant, guardrails, fundedCount] = await Promise.all([
    fetchTenantSocialGate(slug),
    fetchPlatformGuardrails(),
    countFundedSocialTenants(),
  ]);
  if (!tenant) throw new Error("Tenant not found.");

  const existing = tenant.zernioProfileIds[0];
  if (existing) return { profileId: existing, created: false };

  const gate = evaluateZernioProfileConnect({ tenant, guardrails, fundedTenantCount: fundedCount });
  if (!gate.allow) throw guardError(gate);

  const body = {
    name: name.slice(0, 80) || slug,
    description: `Axiom tenant ${slug}`,
    externalId: slug.slice(0, 255),
  };
  const created = await zernioFetch<{ profile?: { _id?: string } }>("/profiles", {
    method: "POST",
    body: JSON.stringify(body),
  });
  const profileId = created.profile?._id;
  if (!profileId) throw new Error("Zernio did not return a profile id.");
  await appendZernioProfileId(slug, profileId);
  return { profileId, created: true };
}

/** OAuth connect URL for a platform; never returned during $1 trial without funded billing. */
export async function zernioConnectUrl(input: {
  slug: string;
  platform: ZernioConnectPlatform;
  businessName: string;
  redirectUrl?: string;
}): Promise<{ authUrl: string; profileId: string }> {
  const { profileId } = await ensureZernioProfileForTenant(input.slug, input.businessName);
  const params = new URLSearchParams({ profileId });
  if (input.redirectUrl?.trim()) params.set("redirect_url", input.redirectUrl.trim());
  const json = await zernioFetch<{ authUrl?: string }>(
    `/connect/${encodeURIComponent(input.platform)}?${params.toString()}`,
    { method: "GET" },
  );
  if (!json.authUrl) throw new Error("Zernio did not return an auth URL.");
  return { authUrl: json.authUrl, profileId };
}

export async function listZernioAccountsForTenant(slug: string, profileId: string) {
  const tenant = await fetchTenantSocialGate(slug);
  if (!tenant || !tenant.zernioProfileIds.includes(profileId)) {
    throw new Error("That Zernio profile is not linked to this tenant.");
  }
  const client = await zernioClient();
  const { data } = await client.accounts.listAccounts({ profileId });
  return data;
}

async function assertTenantMayPublish(slug: string, profileId: string) {
  const [tenant, guardrails] = await Promise.all([fetchTenantSocialGate(slug), fetchPlatformGuardrails()]);
  if (!tenant) {
    return {
      allow: false as const,
      reason: "tenant_not_funded" as const,
      message: "Tenant not found.",
    };
  }
  return evaluateZernioPublish({ tenant, guardrails, profileId });
}

/** Publishes via Zernio; increments quota only after a successful createPost. */
export async function publishZernioPostForTenant(input: {
  slug: string;
  profileId: string;
  content: string;
  platforms: ZernioPublishPlatform[];
  publishNow?: boolean;
  scheduledFor?: string;
}): Promise<{ postId: string }> {
  const gate = await assertTenantMayPublish(input.slug, input.profileId);
  if (!gate.allow) throw guardError(gate);
  if (!input.platforms.length) throw new Error("No Zernio platforms selected.");

  const client = await zernioClient();
  const { data } = await client.posts.createPost({
    body: {
      content: input.content,
      platforms: input.platforms.map((row) => ({
        platform: row.platform,
        accountId: row.accountId,
      })),
      ...(input.scheduledFor ? { scheduledFor: input.scheduledFor } : {}),
      ...(input.publishNow === true ? { publishNow: true } : {}),
    },
  });
  const postId = data.post?._id;
  if (!postId) throw new Error("Zernio publish did not return a post id.");
  await incrementSocialPostsUsed(input.slug);
  return { postId };
}

const CHANNEL_TO_ZERNIO: Record<string, string> = {
  facebook: "facebook",
  instagram: "instagram",
  gbp: "googlebusiness",
};

/** Maps Axiom shop channels to Zernio accountIds on the tenant profile. */
export async function tryZernioPublishForShopChannels(input: {
  slug: string;
  profileId: string;
  caption: string;
  channels: string[];
  publishNow?: boolean;
}): Promise<{
  ok: boolean;
  delivered: Array<{
    channel: string;
    ok: boolean;
    platformPostId?: string;
    deliveredAt?: string;
    error?: string;
  }>;
  pending: string[];
  lastError: string;
}> {
  const gate = await assertTenantMayPublish(input.slug, input.profileId);
  if (!gate.allow) {
    return { ok: false, delivered: [], pending: input.channels, lastError: gate.message };
  }
  const accountsPayload = await listZernioAccountsForTenant(input.slug, input.profileId);
  const accounts = Array.isArray(accountsPayload)
    ? accountsPayload
    : accountsPayload && typeof accountsPayload === "object" && "accounts" in accountsPayload
      ? (accountsPayload as { accounts: Array<{ _id?: string; platform?: string }> }).accounts
      : [];
  const wanted = input.channels
    .map((ch) => CHANNEL_TO_ZERNIO[ch] ?? ch)
    .filter(Boolean);
  const platforms: ZernioPublishPlatform[] = [];
  const delivered: Array<{
    channel: string;
    ok: boolean;
    platformPostId?: string;
    deliveredAt?: string;
    error?: string;
  }> = [];
  const pending: string[] = [];
  for (const channel of input.channels) {
    const platform = CHANNEL_TO_ZERNIO[channel] ?? channel;
    const account = accounts.find(
      (row) => (row.platform ?? "").toLowerCase() === platform.toLowerCase() && row._id,
    );
    if (!account?._id) {
      pending.push(channel);
      delivered.push({ channel, ok: false, error: "no_zernio_account" });
      continue;
    }
    platforms.push({ platform, accountId: account._id });
  }
  const toPublish = platforms.filter((row) => wanted.includes(row.platform));
  if (!toPublish.length) {
    return { ok: false, delivered, pending, lastError: "no_zernio_accounts_connected" };
  }
  const { postId } = await publishZernioPostForTenant({
    slug: input.slug,
    profileId: input.profileId,
    content: input.caption,
    platforms: toPublish,
    publishNow: input.publishNow,
  });
  for (const row of toPublish) {
    const channel =
      Object.entries(CHANNEL_TO_ZERNIO).find(([, p]) => p === row.platform)?.[0] ?? row.platform;
    delivered.push({
      channel,
      ok: true,
      platformPostId: postId,
      deliveredAt: new Date().toISOString(),
    });
  }
  return { ok: true, delivered, pending, lastError: "" };
}

export { evaluateZernioProfileConnect, evaluateZernioPublish } from "@/lib/zernio-guards";