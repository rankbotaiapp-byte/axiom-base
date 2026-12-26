import "server-only";

import { getSql } from "@/lib/db";
import { cleanShopSlug } from "./hydrate-storefront";
import { nextPinFailure, pinLockState } from "./tenant-admin-pin";

const memory = new Map<string, { failCount: number; lockedUntil: number }>();

export async function readPinLock(slug: string): Promise<{ locked: boolean; retryAfterMs: number }> {
  const key = cleanShopSlug(slug);
  const sql = await getSql();
  const rows = await sql<{ admin_pin_fail_count: number | null; admin_pin_locked_until: string | Date | null }>`
    select admin_pin_fail_count, admin_pin_locked_until from shops where slug = ${key} limit 1
  `.catch(() => [] as { admin_pin_fail_count: number | null; admin_pin_locked_until: string | Date | null }[]);
  if (rows[0]) {
    return pinLockState({
      failCount: Number(rows[0].admin_pin_fail_count ?? 0),
      lockedUntil: rows[0].admin_pin_locked_until,
    });
  }
  const mem = memory.get(key);
  return pinLockState({
    failCount: mem?.failCount ?? 0,
    lockedUntil: mem?.lockedUntil ? new Date(mem.lockedUntil) : null,
  });
}

export async function recordPinFailure(slug: string): Promise<{ locked: boolean; retryAfterMs: number }> {
  const key = cleanShopSlug(slug);
  const sql = await getSql();
  const rows = await sql<{ admin_pin_fail_count: number | null }>`
    select admin_pin_fail_count from shops where slug = ${key} limit 1
  `.catch(() => [] as { admin_pin_fail_count: number | null }[]);
  const next = nextPinFailure(Number(rows[0]?.admin_pin_fail_count ?? memory.get(key)?.failCount ?? 0));
  memory.set(key, {
    failCount: next.failCount,
    lockedUntil: next.lockedUntil?.getTime() ?? 0,
  });
  if (rows[0]) {
    await sql`
      update shops
      set admin_pin_fail_count = ${next.failCount},
          admin_pin_locked_until = ${next.lockedUntil ? next.lockedUntil.toISOString() : null}
      where slug = ${key}
    `.catch(() => undefined);
  }
  return pinLockState({ failCount: next.failCount, lockedUntil: next.lockedUntil });
}

export async function clearPinFailures(slug: string): Promise<void> {
  const key = cleanShopSlug(slug);
  memory.delete(key);
  const sql = await getSql();
  await sql`
    update shops
    set admin_pin_fail_count = 0,
        admin_pin_locked_until = null
    where slug = ${key}
  `.catch(() => undefined);
}
