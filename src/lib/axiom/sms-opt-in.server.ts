import "server-only";
import { getSql } from "@/lib/db";
import { phoneTail, smsAllowed } from "./daily-cockpit";

/**
 * SMS opt-in ledger. Automated outreach SMS go only to numbers with a live row here
 * (checkbox consent on a public form). STOP / opt-out keywords revoke it.
 */
export async function recordSmsOptIn(phone: string, source: string): Promise<void> {
  const tail = phoneTail(phone);
  if (!tail) return;
  try {
    const sql = await getSql();
    await sql`
      insert into sms_opt_ins (phone_tail, source, consented_at, revoked_at)
      values (${tail}, ${source.slice(0, 60)}, now(), null)
      on conflict (phone_tail) do update
        set source = excluded.source, consented_at = now(), revoked_at = null
    `;
  } catch (err) {
    console.warn("[sms-opt-in] record failed", err instanceof Error ? err.message.slice(0, 120) : err);
  }
}

export async function revokeSmsOptIn(phone: string): Promise<void> {
  const tail = phoneTail(phone);
  if (!tail) return;
  try {
    const sql = await getSql();
    await sql`update sms_opt_ins set revoked_at = now() where phone_tail = ${tail} and revoked_at is null`;
  } catch {
    /* ledger missing in an old snapshot: nothing to revoke */
  }
}

/** Fails closed: a missing table or a lookup error means no SMS. */
export async function hasSmsOptIn(phone: string): Promise<boolean> {
  const tail = phoneTail(phone);
  if (!tail) return false;
  try {
    const sql = await getSql();
    const rows = await sql<{ revoked_at: unknown }>`
      select revoked_at from sms_opt_ins where phone_tail = ${tail} limit 1
    `;
    const row = rows[0];
    return smsAllowed(row ? { revokedAt: row.revoked_at ? String(row.revoked_at) : null } : null);
  } catch {
    return false;
  }
}
