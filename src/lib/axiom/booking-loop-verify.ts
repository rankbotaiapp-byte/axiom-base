/**
 * Isolated booking → schedule → notify verifier helpers (pure, node:test).
 * Synthetic rows are tagged `canary+` / `is_test` so cleanup cannot touch live leads.
 */

import { isReserved555Number } from "./demand-radar.ts";
import { isNotifyEmail } from "./notify-target.ts";

export const CANARY_TAG = "canary+";
export const BOOKING_LOOP_SLUG_PREFIX = "canary-booking-loop-";
export const SHOP_TIME_ZONE = "America/Los_Angeles";

export function liveNotifyRequested(argv: readonly string[], env: Record<string, string | undefined> = {}): boolean {
  return argv.includes("--live-notify") || env.VERIFY_LIVE_NOTIFY === "1";
}

export function canaryTestRunId(runId: string): string {
  const id = runId.trim() || "run";
  return id.startsWith(CANARY_TAG) ? id : `${CANARY_TAG}${id}`;
}

export function canarySlug(runId: string): string {
  const tail = runId.replace(/[^a-z0-9]/gi, "").slice(-10).toLowerCase() || "x";
  return `${BOOKING_LOOP_SLUG_PREFIX}${tail}`.slice(0, 80);
}

export function liveNotifyBlockedReason(phone: string, email: string): string {
  if (!phone.trim() || !email.trim()) return "TEST_NOTIFY_PHONE and TEST_NOTIFY_EMAIL are required for --live-notify";
  if (isReserved555Number(phone)) return "TEST_NOTIFY_PHONE is a reserved 555 number";
  if (!isNotifyEmail(email)) return "TEST_NOTIFY_EMAIL is not a valid email";
  return "";
}

/** Convert a naive local wall time in `timeZone` to a UTC Date. */
export function utcFromZonedWall(timeZone: string, wallIso: string): Date {
  const naive = wallIso.trim().replace(" ", "T");
  const wanted = Date.parse(`${naive}Z`);
  if (!Number.isFinite(wanted)) return new Date(NaN);
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const asUtcMs = (ms: number) => {
    const bag: Record<string, string> = {};
    for (const part of fmt.formatToParts(new Date(ms))) {
      if (part.type !== "literal") bag[part.type] = part.value;
    }
    return Date.UTC(
      Number(bag.year),
      Number(bag.month) - 1,
      Number(bag.day),
      Number(bag.hour),
      Number(bag.minute),
      Number(bag.second),
    );
  };
  return new Date(wanted - (asUtcMs(wanted) - wanted));
}

export function formatWallInZone(iso: string, timeZone: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).format(date).replace(" ", "T");
}
