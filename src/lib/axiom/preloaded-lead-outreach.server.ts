import "server-only";

import type { Sql } from "@/lib/db";

export type PreloadedLeadOutreachEnrichment = {
  city: string;
  county: string;
  contactName: string;
  reviewScore: number | null;
  reviewCount: number | null;
  hasWebsite: boolean | null;
  website: string;
};

function numOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export async function loadPreloadedLeadOutreachEnrichment(
  sql: Sql,
  leadSlug: string,
): Promise<PreloadedLeadOutreachEnrichment | null> {
  const key = leadSlug.trim();
  if (!key) return null;
  const rows = await sql<{
    city: string | null;
    county: string | null;
    contact_name: string | null;
    review_score: number | null;
    review_count: number | null;
    has_website: boolean | null;
    website: string | null;
  }>`
    select city, county, contact_name, review_score, review_count, has_website, website
    from preloaded_leads
    where lead_slug = ${key}
    limit 1
  `.catch(() => []);
  const row = rows[0];
  if (!row) return null;
  return {
    city: String(row.city ?? "").trim(),
    county: String(row.county ?? "").trim(),
    contactName: String(row.contact_name ?? "").trim(),
    reviewScore: numOrNull(row.review_score),
    reviewCount: numOrNull(row.review_count),
    hasWebsite: row.has_website ?? null,
    website: String(row.website ?? "").trim(),
  };
}