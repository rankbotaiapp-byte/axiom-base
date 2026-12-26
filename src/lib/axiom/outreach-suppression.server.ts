import { outreachStatusSources, type OutreachLifecycleStatus } from "./lead-hero-routing";

type Sql = {
  <T>(strings: TemplateStringsArray, ...values: unknown[]): Promise<T[]>;
};

/**
 * Checked before every send: opt-out/bounce suppression list, quarantine, any real
 * (non-simulated) replied/bounced/unsubscribed event, or a lead already marked
 * replied/suppressed.
 */
export async function destinationSuppressed(
  sql: Sql,
  target: { leadSlug: string; phone: string; email: string },
): Promise<boolean> {
  const slug = (target.leadSlug ?? "").trim();
  const email = (target.email ?? "").trim().toLowerCase();
  const digits = (target.phone ?? "").replace(/\D/g, "");
  const tail = digits.length >= 10 ? digits.slice(-10) : "";
  try {
    const rows = await sql<{ hit: number }>`
      select 1 as hit from outreach_suppressions
      where (${email} <> '' and lower(email) = ${email})
         or (${tail} <> '' and btrim(phone) <> '' and right(regexp_replace(phone, '\\D', '', 'g'), 10) = ${tail})
      union all
      select 1 as hit from outreach_lead_quarantine
      where ${slug} <> '' and lead_slug = ${slug}
      union all
      select 1 as hit from outreach_interaction_events
      where ${slug} <> '' and lead_id = ${slug} and is_simulated = false
        and event_type in ('replied', 'bounced', 'unsubscribed')
      union all
      select 1 as hit from preloaded_leads
      where ${slug} <> '' and lead_slug = ${slug} and outreach_status in ('replied', 'suppressed')
      limit 1
    `;
    return rows.length > 0;
  } catch (err) {
    void import("./platform-guards.server").then(({ recordDeadLetter }) =>
      recordDeadLetter({
        source: "outreach-suppression",
        reason: "suppression_lookup_failed",
        payload: { message: (err instanceof Error ? err.message : String(err)).slice(0, 200) },
      }),
    );
    return true;
  }
}

/** Forward-only lifecycle write on preloaded_leads.outreach_status. Never throws. */
export async function setLeadOutreachStatus(sql: Sql, leadSlug: string, status: OutreachLifecycleStatus): Promise<void> {
  const slug = (leadSlug ?? "").trim();
  if (!slug) return;
  // Comma-fenced list of allowed current values ('' included), matched with position().
  const from = `,${outreachStatusSources(status).join(",")},`;
  try {
    await sql`
      update preloaded_leads set outreach_status = ${status}
      where lead_slug = ${slug}
        and position(',' || coalesce(outreach_status, '') || ',' in ${from}) > 0
    `;
  } catch (err) {
    console.warn("[outreach-status] update skipped", err instanceof Error ? err.message.slice(0, 160) : err);
  }
}
