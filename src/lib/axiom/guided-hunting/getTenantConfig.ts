import { defaultGuidedHuntingConfig } from './defaults';
import { deepMerge } from './merge';
import type { DeepPartial, GuidedHuntingConfig } from './types';

type Overrides = DeepPartial<GuidedHuntingConfig>;

const LOCAL_TENANTS: Record<string, Overrides> = {};

const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/;

async function loadTenantOverrides(slug: string): Promise<Overrides | null> {
  const base = process.env.AXIOM_CONFIG_API_URL;
  if (!base) return LOCAL_TENANTS[slug] ?? {};

  const res = await fetch(`${base.replace(/\/$/, '')}/tenants/${slug}/modules/guided-hunting`, {
    headers: process.env.AXIOM_CONFIG_API_KEY ? { Authorization: `Bearer ${process.env.AXIOM_CONFIG_API_KEY}` } : undefined,
    next: { revalidate: 60, tags: [`tenant:${slug}`] },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Axiom config API responded ${res.status} for tenant "${slug}"`);
  return (await res.json()) as Overrides;
}

export async function getGuidedHuntingConfig(tenant: string): Promise<GuidedHuntingConfig | null> {
  const slug = tenant.toLowerCase();
  if (!SLUG.test(slug)) return null;

  const overrides = await loadTenantOverrides(slug);
  if (overrides === null) return null;

  return { ...deepMerge(defaultGuidedHuntingConfig, overrides), tenantId: slug };
}