import {
  parseZernioProfileIds,
  socialBillingPatchForInvoicePaid,
  type PlatformGuardrails,
  type SocialBillingStatus,
  type TenantSocialGate,
  DEFAULT_PLATFORM_GUARDRAILS,
} from "@/lib/zernio-guards";

function supabaseService(): { url: string; key: string } | null {
  const url = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim().replace(/\/$/, "");
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY || "").trim();
  if (!url || !key) return null;
  return { url, key };
}

function headers(key: string, prefer = "return=representation"): HeadersInit {
  return {
    apikey: key,
    authorization: `Bearer ${key}`,
    "content-type": "application/json",
    prefer,
  };
}

type TenantRow = {
  slug: string;
  social_autopilot_enabled: boolean;
  social_billing_status: SocialBillingStatus;
  zernio_profile_ids: unknown;
  social_max_profiles: number;
  social_monthly_post_quota: number;
  social_posts_used_this_cycle: number;
};

function rowToGate(row: TenantRow): TenantSocialGate {
  return {
    slug: row.slug,
    socialAutopilotEnabled: row.social_autopilot_enabled === true,
    socialBillingStatus: row.social_billing_status,
    zernioProfileIds: parseZernioProfileIds(row.zernio_profile_ids),
    socialMaxProfiles: row.social_max_profiles ?? 3,
    socialMonthlyPostQuota: row.social_monthly_post_quota ?? 16,
    socialPostsUsedThisCycle: row.social_posts_used_this_cycle ?? 0,
  };
}

const TENANT_SELECT =
  "slug,social_autopilot_enabled,social_billing_status,zernio_profile_ids,social_max_profiles,social_monthly_post_quota,social_posts_used_this_cycle";

export async function fetchTenantSocialGate(slug: string): Promise<TenantSocialGate | null> {
  const supabase = supabaseService();
  if (!supabase || !slug.trim()) return null;
  const res = await fetch(
    `${supabase.url}/rest/v1/tenants?slug=eq.${encodeURIComponent(slug.trim())}&select=${TENANT_SELECT}&limit=1`,
    { headers: headers(supabase.key, "return=representation"), cache: "no-store" },
  ).catch(() => null);
  if (!res?.ok) return null;
  const rows = (await res.json()) as TenantRow[];
  const row = rows[0];
  return row ? rowToGate(row) : null;
}

export async function fetchPlatformGuardrails(): Promise<PlatformGuardrails> {
  const supabase = supabaseService();
  if (!supabase) return { ...DEFAULT_PLATFORM_GUARDRAILS };
  const res = await fetch(
    `${supabase.url}/rest/v1/platform_guardrails?id=eq.1&select=allow_new_zernio_profiles,allow_outbound_social_publish,max_funded_social_tenants&limit=1`,
    { headers: headers(supabase.key), cache: "no-store" },
  ).catch(() => null);
  if (!res?.ok) return { ...DEFAULT_PLATFORM_GUARDRAILS };
  const rows = (await res.json()) as Array<{
    allow_new_zernio_profiles: boolean;
    allow_outbound_social_publish: boolean;
    max_funded_social_tenants: number;
  }>;
  const row = rows[0];
  if (!row) return { ...DEFAULT_PLATFORM_GUARDRAILS };
  return {
    allowNewZernioProfiles: row.allow_new_zernio_profiles === true,
    allowOutboundSocialPublish: row.allow_outbound_social_publish === true,
    maxFundedSocialTenants: row.max_funded_social_tenants ?? 5,
  };
}

export async function listTenantZernioProfileLinks(): Promise<Array<{ slug: string; profileIds: string[] }>> {
  const supabase = supabaseService();
  if (!supabase) return [];
  const res = await fetch(`${supabase.url}/rest/v1/tenants?select=slug,zernio_profile_ids&limit=500`, {
    headers: headers(supabase.key),
    cache: "no-store",
  }).catch(() => null);
  if (!res?.ok) return [];
  const rows = (await res.json()) as Array<{ slug: string; zernio_profile_ids: unknown }>;
  return rows
    .map((row) => ({
      slug: row.slug,
      profileIds: parseZernioProfileIds(row.zernio_profile_ids),
    }))
    .filter((row) => row.slug && row.profileIds.length > 0);
}

export async function countFundedSocialTenants(): Promise<number> {
  const supabase = supabaseService();
  if (!supabase) return 0;
  const res = await fetch(
    `${supabase.url}/rest/v1/tenants?social_billing_status=eq.funded&social_autopilot_enabled=eq.true&select=slug`,
    { headers: { ...headers(supabase.key), prefer: "count=exact" }, cache: "no-store" },
  ).catch(() => null);
  if (!res?.ok) return 0;
  const range = res.headers.get("content-range");
  if (!range) return 0;
  const match = /\/(\d+)$/.exec(range);
  return match ? Number(match[1]) : 0;
}

export async function writePlatformGuardrails(
  patch: Partial<PlatformGuardrails>,
): Promise<PlatformGuardrails> {
  const supabase = supabaseService();
  if (!supabase) throw new Error("Supabase is not configured.");
  const current = await fetchPlatformGuardrails();
  const next: PlatformGuardrails = {
    allowNewZernioProfiles:
      patch.allowNewZernioProfiles ?? current.allowNewZernioProfiles,
    allowOutboundSocialPublish:
      patch.allowOutboundSocialPublish ?? current.allowOutboundSocialPublish,
    maxFundedSocialTenants: patch.maxFundedSocialTenants ?? current.maxFundedSocialTenants,
  };
  const res = await fetch(`${supabase.url}/rest/v1/platform_guardrails?id=eq.1`, {
    method: "PATCH",
    headers: headers(supabase.key, "return=minimal"),
    body: JSON.stringify({
      allow_new_zernio_profiles: next.allowNewZernioProfiles,
      allow_outbound_social_publish: next.allowOutboundSocialPublish,
      max_funded_social_tenants: next.maxFundedSocialTenants,
      updated_at: new Date().toISOString(),
    }),
  });
  if (!res.ok) throw new Error("Could not save platform guardrails.");
  return next;
}

export async function patchTenantSocialFields(
  slug: string,
  body: Record<string, unknown>,
): Promise<void> {
  const supabase = supabaseService();
  if (!supabase || !slug.trim()) return;
  await fetch(`${supabase.url}/rest/v1/tenants?slug=eq.${encodeURIComponent(slug.trim())}`, {
    method: "PATCH",
    headers: headers(supabase.key, "return=minimal"),
    body: JSON.stringify(body),
  }).catch((err) => {
    console.error("[tenant-social-billing] supabase patch failed", err instanceof Error ? err.message : err);
  });
}

export async function syncSocialBillingFromInvoicePaid(slug: string, amountPaidCents: number): Promise<void> {
  const patch = socialBillingPatchForInvoicePaid(amountPaidCents);
  if (!patch || !slug.trim()) return;
  await patchTenantSocialFields(slug, patch);
}

export async function syncSocialBillingFromInvoiceFailed(slug: string): Promise<void> {
  if (!slug.trim()) return;
  await patchTenantSocialFields(slug, { social_billing_status: "past_due" });
}

export async function appendZernioProfileId(slug: string, profileId: string): Promise<string[]> {
  const tenant = await fetchTenantSocialGate(slug);
  if (!tenant) throw new Error("Tenant not found.");
  if (tenant.zernioProfileIds.includes(profileId)) return tenant.zernioProfileIds;
  const next = [...tenant.zernioProfileIds, profileId];
  await patchTenantSocialFields(slug, { zernio_profile_ids: next });
  return next;
}

export async function incrementSocialPostsUsed(slug: string): Promise<number> {
  const tenant = await fetchTenantSocialGate(slug);
  if (!tenant) throw new Error("Tenant not found.");
  const next = tenant.socialPostsUsedThisCycle + 1;
  await patchTenantSocialFields(slug, { social_posts_used_this_cycle: next });
  return next;
}