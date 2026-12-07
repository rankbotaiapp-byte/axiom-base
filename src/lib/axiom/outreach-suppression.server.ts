import { env } from "@/lib/env.server";
import { parseOutreachMode } from "./outreach-queue";

type Sql = {
  <T>(strings: TemplateStringsArray, ...values: unknown[]): Promise<T[]>;
};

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
      limit 1
    `;
    return rows.length > 0;
  } catch (err) {
    const mode = parseOutreachMode(env("OUTREACH_MODE"));
    if (mode === "live") {
      void import("./platform-guards.server").then(({ recordDeadLetter }) =>
        recordDeadLetter({
          source: "outreach-suppression",
          reason: "suppression_lookup_failed",
          payload: { message: (err instanceof Error ? err.message : String(err)).slice(0, 200) },
        }),
      );
      return true;
    }
    return false;
  }
}