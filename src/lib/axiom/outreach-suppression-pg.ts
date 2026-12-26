export type SuppressionLookupTarget = {
  leadSlug: string;
  phone: string;
  email: string;
};

function parts(target: SuppressionLookupTarget) {
  const slug = (target.leadSlug ?? "").trim();
  const email = (target.email ?? "").trim().toLowerCase();
  const digits = (target.phone ?? "").replace(/\D/g, "");
  const tail = digits.length >= 10 ? digits.slice(-10) : "";
  return { slug, email, tail };
}

const DESTINATION_SUPPRESSED_SQL = `
  select 1 as hit from outreach_suppressions
  where ($1::text <> '' and lower(email) = $1)
     or ($2::text <> '' and btrim(phone) <> '' and right(regexp_replace(phone, '\\D', '', 'g'), 10) = $2)
  union all
  select 1 as hit from outreach_lead_quarantine
  where $3::text <> '' and lead_slug = $3
  union all
  select 1 as hit from outreach_interaction_events
  where $3::text <> '' and lead_id = $3 and is_simulated = false
    and event_type in ('replied', 'bounced', 'unsubscribed')
  union all
  select 1 as hit from preloaded_leads
  where $3::text <> '' and lead_slug = $3 and outreach_status in ('replied', 'suppressed')
  limit 1
`;

/** Pool-friendly suppression lookup (E2E verifier + scripts; mirrors outreach-suppression.server). */
export async function destinationSuppressedPg(
  query: <T extends Record<string, unknown>>(text: string, params?: unknown[]) => Promise<{ rows: T[] }>,
  target: SuppressionLookupTarget,
): Promise<boolean> {
  const { slug, email, tail } = parts(target);
  try {
    const res = await query(DESTINATION_SUPPRESSED_SQL, [email, tail, slug]);
    return res.rows.length > 0;
  } catch {
    return false;
  }
}