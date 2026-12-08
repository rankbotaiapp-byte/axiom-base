import { resolveNs } from "node:dns/promises";
import { getSql } from "@/lib/db";
import {
  apexDomain,
  customDomainLookupHosts,
  customDomainTarget,
  detectRegistrarFromNs,
  dnsRecordForHost,
  mergePreviousSlugs,
  normalizeCustomDomain,
  sanitizeTenantSlug,
  type CustomDomainMode,
  type RegistrarDetectResult,
} from "@/lib/axiom/custom-domain";
import { resolvePublicAppOrigin } from "@/lib/axiom/public-app-url";
import { assertStorefrontOwner } from "@/lib/axiom/storefront-unlock.server";
import { fetchTenantSocialGate } from "@/lib/axiom/tenant-social-billing.server";
import { tenantSocialFunded } from "@/lib/zernio-guards";

function supabaseService(): { url: string; key: string } | null {
  const url = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim().replace(/\/$/, "");
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY || "").trim();
  if (!url || !key) return null;
  return { url, key };
}

function sbHeaders(key: string, prefer = "return=representation"): HeadersInit {
  return {
    apikey: key,
    authorization: `Bearer ${key}`,
    "content-type": "application/json",
    prefer,
  };
}

type TenantDomainRow = {
  slug: string;
  custom_domain: string | null;
  custom_domain_verified: boolean;
  previous_slugs: string[] | null;
  social_billing_status?: string;
};

export async function fetchTenantRowBySlug(slug: string): Promise<TenantDomainRow | null> {
  const supabase = supabaseService();
  if (!supabase) return null;
  const res = await fetch(
    `${supabase.url}/rest/v1/tenants?slug=eq.${encodeURIComponent(slug)}&select=slug,custom_domain,custom_domain_verified,previous_slugs,social_billing_status&limit=1`,
    { headers: sbHeaders(supabase.key), cache: "no-store" },
  ).catch(() => null);
  if (!res?.ok) return null;
  const rows = (await res.json()) as TenantDomainRow[];
  return rows[0] ?? null;
}

export async function resolveCanonicalSlugFromAlias(alias: string): Promise<string | null> {
  const key = alias.trim().toLowerCase();
  if (!key) return null;
  const supabase = supabaseService();
  if (!supabase) return null;
  const primary = await fetch(
    `${supabase.url}/rest/v1/tenants?slug=eq.${encodeURIComponent(key)}&select=slug&limit=1`,
    { headers: sbHeaders(supabase.key), cache: "no-store" },
  ).catch(() => null);
  if (primary?.ok) {
    const rows = (await primary.json()) as Array<{ slug: string }>;
    if (rows[0]?.slug) return rows[0].slug;
  }
  const hist = await fetch(
    `${supabase.url}/rest/v1/tenants?previous_slugs=cs.{"${key}"}&select=slug&limit=1`,
    { headers: sbHeaders(supabase.key), cache: "no-store" },
  ).catch(() => null);
  if (!hist?.ok) return null;
  const rows = (await hist.json()) as Array<{ slug: string }>;
  return rows[0]?.slug ?? null;
}

export async function lookupTenantSlugByCustomDomain(host: string): Promise<string | null> {
  const supabase = supabaseService();
  if (!supabase) return null;
  for (const candidate of customDomainLookupHosts(host)) {
    const res = await fetch(
      `${supabase.url}/rest/v1/tenants?custom_domain=eq.${encodeURIComponent(candidate)}&select=slug&limit=1`,
      { headers: sbHeaders(supabase.key), cache: "no-store" },
    ).catch(() => null);
    if (!res?.ok) continue;
    const rows = (await res.json()) as Array<{ slug: string }>;
    if (rows[0]?.slug) return rows[0].slug;
  }
  return null;
}

export async function checkTenantSlugAvailability(
  desired: string,
  currentSlug?: string,
): Promise<{ available: boolean; reason?: string }> {
  const sanitized = sanitizeTenantSlug(desired);
  if (!sanitized.ok) return { available: false, reason: sanitized.reason };
  if (currentSlug && sanitized.slug === currentSlug.trim().toLowerCase()) {
    return { available: true };
  }
  const supabase = supabaseService();
  if (!supabase) return { available: false, reason: "Desk database offline — try again in a moment." };

  const takenPrimary = await fetch(
    `${supabase.url}/rest/v1/tenants?slug=eq.${encodeURIComponent(sanitized.slug)}&select=slug&limit=1`,
    { headers: sbHeaders(supabase.key), cache: "no-store" },
  ).catch(() => null);
  if (takenPrimary?.ok) {
    const rows = (await takenPrimary.json()) as Array<{ slug: string }>;
    if (rows[0]) return { available: false, reason: "That link is already taken." };
  }

  const takenHistory = await fetch(
    `${supabase.url}/rest/v1/tenants?previous_slugs=cs.{"${sanitized.slug}"}&select=slug&limit=1`,
    { headers: sbHeaders(supabase.key), cache: "no-store" },
  ).catch(() => null);
  if (takenHistory?.ok) {
    const rows = (await takenHistory.json()) as Array<{ slug: string }>;
    if (rows[0]) return { available: false, reason: "That wording was used before — pick something new." };
  }

  try {
    const sql = await getSql();
    const shop = await sql<{ slug: string }>`select slug from shops where slug = ${sanitized.slug} limit 1`;
    if (shop[0] && shop[0].slug !== currentSlug?.trim().toLowerCase()) {
      return { available: false, reason: "That link is already taken." };
    }
  } catch {
    /* shops table optional during sim */
  }

  return { available: true };
}

export async function updateTenantSlug(request: Request, currentSlug: string, desiredRaw: string): Promise<{ slug: string }> {
  await assertStorefrontOwner(currentSlug, request);
  const sanitized = sanitizeTenantSlug(desiredRaw);
  if (!sanitized.ok) {
    const error = new Error(sanitized.reason);
    (error as Error & { status: number }).status = 400;
    throw error;
  }
  const nextSlug = sanitized.slug;
  if (nextSlug === currentSlug.trim().toLowerCase()) return { slug: nextSlug };

  const available = await checkTenantSlugAvailability(nextSlug, currentSlug);
  if (!available.available) {
    const error = new Error(available.reason || "Slug unavailable");
    (error as Error & { status: number }).status = 409;
    throw error;
  }

  const row = await fetchTenantRowBySlug(currentSlug);
  const previous = mergePreviousSlugs(row?.previous_slugs ?? [], currentSlug);

  const sql = await getSql();
  await sql`update shops set slug = ${nextSlug} where slug = ${currentSlug}`;
  await sql`update storefront_configs set slug = ${nextSlug} where slug = ${currentSlug}`;
  await sql`
    update storefront_configs
    set config = jsonb_set(config::jsonb, '{slug}', to_jsonb(${nextSlug}::text))
    where slug = ${nextSlug}
  `.catch(() => undefined);
  await sql`update claim_unlock_sessions set shop_slug = ${nextSlug} where shop_slug = ${currentSlug}`.catch(() => undefined);

  const supabase = supabaseService();
  if (supabase) {
    await fetch(`${supabase.url}/rest/v1/tenants?slug=eq.${encodeURIComponent(currentSlug)}`, {
      method: "PATCH",
      headers: sbHeaders(supabase.key, "return=minimal"),
      body: JSON.stringify({ slug: nextSlug, previous_slugs: previous }),
    });
  }

  return { slug: nextSlug };
}

async function assertFundedForCustomDomain(slug: string): Promise<void> {
  const gate = await fetchTenantSocialGate(slug);
  if (!gate || !tenantSocialFunded(gate)) {
    const error = new Error(
      "Custom domains unlock after your $150/mo or $1,500 lifetime plan settles — not during the $1 trial.",
    );
    (error as Error & { status: number }).status = 402;
    throw error;
  }
}

export async function detectRegistrar(domain: string): Promise<RegistrarDetectResult> {
  const apex = apexDomain(domain);
  try {
    const ns = await resolveNs(apex);
    return detectRegistrarFromNs(ns, apex);
  } catch {
    return detectRegistrarFromNs([], apex);
  }
}

type VercelCfg = { token: string; projectId: string; teamId?: string };

function vercelCfg(): VercelCfg | null {
  const token = (process.env.VERCEL_TOKEN || "").trim();
  const projectId = (process.env.VERCEL_PROJECT_ID || "").trim();
  if (!token || !projectId) return null;
  const teamId = (process.env.VERCEL_TEAM_ID || "").trim();
  return { token, projectId, teamId: teamId || undefined };
}

function vercelUrl(path: string, teamId?: string): string {
  const base = `https://api.vercel.com${path}`;
  if (!teamId) return base;
  const sep = path.includes("?") ? "&" : "?";
  return `${base}${sep}teamId=${encodeURIComponent(teamId)}`;
}

export async function registerDomainOnVercel(domain: string): Promise<{ ok: boolean; detail?: string }> {
  const cfg = vercelCfg();
  if (!cfg) return { ok: false, detail: "Vercel auto-wiring is not configured on this deployment." };
  const res = await fetch(vercelUrl(`/v10/projects/${cfg.projectId}/domains`, cfg.teamId), {
    method: "POST",
    headers: {
      authorization: `Bearer ${cfg.token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ name: domain }),
  }).catch(() => null);
  if (!res) return { ok: false, detail: "Vercel API unreachable." };
  if (res.ok || res.status === 409) return { ok: true };
  const text = await res.text().catch(() => "");
  return { ok: false, detail: text.slice(0, 200) || `Vercel ${res.status}` };
}

export async function fetchVercelDomainVerified(domain: string): Promise<boolean> {
  const cfg = vercelCfg();
  if (!cfg) return false;
  const res = await fetch(
    vercelUrl(`/v9/projects/${cfg.projectId}/domains/${encodeURIComponent(domain)}/config`, cfg.teamId),
    { headers: { authorization: `Bearer ${cfg.token}` } },
  ).catch(() => null);
  if (!res?.ok) return false;
  const body = (await res.json()) as { misconfigured?: boolean; configuredBy?: string | null };
  return body.misconfigured === false;
}

export async function assignCustomDomain(
  request: Request,
  shopSlug: string,
  input: string,
  mode: CustomDomainMode,
): Promise<{
  domain: string;
  dns: ReturnType<typeof dnsRecordForHost>;
  registrar: RegistrarDetectResult;
  vercel: { registered: boolean; detail?: string };
}> {
  await assertStorefrontOwner(shopSlug, request);
  await assertFundedForCustomDomain(shopSlug);
  const domain = customDomainTarget(mode, input);
  if (!domain) {
    const error = new Error("Enter a valid domain like brooksplumbing.com");
    (error as Error & { status: number }).status = 400;
    throw error;
  }
  const registrar = await detectRegistrar(domain);
  const dns = dnsRecordForHost(domain);
  const vercel = await registerDomainOnVercel(domain);

  const supabase = supabaseService();
  if (supabase) {
    await fetch(`${supabase.url}/rest/v1/tenants?slug=eq.${encodeURIComponent(shopSlug)}`, {
      method: "PATCH",
      headers: sbHeaders(supabase.key, "return=minimal"),
      body: JSON.stringify({ custom_domain: domain, custom_domain_verified: false }),
    });
  }

  return { domain, dns, registrar, vercel: { registered: vercel.ok, detail: vercel.detail } };
}

export async function refreshCustomDomainStatus(
  request: Request,
  shopSlug: string,
): Promise<{
  domain: string | null;
  verified: boolean;
  statusLabel: "none" | "pending_dns" | "live";
  dns?: ReturnType<typeof dnsRecordForHost>;
  registrar?: RegistrarDetectResult;
}> {
  await assertStorefrontOwner(shopSlug, request);
  const row = await fetchTenantRowBySlug(shopSlug);
  const domain = normalizeCustomDomain(row?.custom_domain || "");
  if (!domain) {
    return { domain: null, verified: false, statusLabel: "none" };
  }
  let verified = row?.custom_domain_verified === true;
  if (!verified) {
    verified = await fetchVercelDomainVerified(domain);
    if (verified) {
      const supabase = supabaseService();
      if (supabase) {
        await fetch(`${supabase.url}/rest/v1/tenants?slug=eq.${encodeURIComponent(shopSlug)}`, {
          method: "PATCH",
          headers: sbHeaders(supabase.key, "return=minimal"),
          body: JSON.stringify({ custom_domain_verified: true }),
        });
      }
    }
  }
  const registrar = await detectRegistrar(domain);
  const dns = dnsRecordForHost(domain);
  return {
    domain,
    verified,
    statusLabel: verified ? "live" : "pending_dns",
    dns,
    registrar,
  };
}

export function publicShareUrl(slug: string): string {
  const origin = resolvePublicAppOrigin() || "https://rankbotapp.com";
  return `${origin.replace(/\/$/, "")}/t/${slug}`;
}