/** Pure today/tomorrow + 24–48h unused proof ranking. No DB, no network. */

export const PROOF_FRESH_MS = 48 * 60 * 60 * 1000;

export type ProofScheduleItem = {
  url: string;
  scheduledFor?: string | Date | null;
  takenAt?: string | Date | null;
  createdAt?: string | Date | null;
  usedAt?: string | Date | null;
};

export function proofDayKey(value: string | Date | null | undefined): string {
  if (!value) return "";
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  const text = String(value).trim();
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(text);
  return match?.[1] ?? "";
}

export function addProofDays(day: string, days: number): string {
  const key = proofDayKey(day);
  if (!key) return "";
  const date = new Date(`${key}T12:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function parseProofScheduleDay(
  value: unknown,
  today: string,
): string {
  const raw = String(value ?? "").trim().toLowerCase();
  if (raw === "tomorrow") return addProofDays(today, 1);
  if (raw === "today" || !raw) return today;
  return proofDayKey(raw) || today;
}

function stampMs(value: string | Date | null | undefined): number {
  if (!value) return Number.NaN;
  if (value instanceof Date) return value.getTime();
  return Date.parse(String(value));
}

function isUnused(item: ProofScheduleItem): boolean {
  return !item.usedAt;
}

function capturedAt(item: ProofScheduleItem): number {
  const taken = stampMs(item.takenAt);
  if (Number.isFinite(taken)) return taken;
  return stampMs(item.createdAt);
}

/**
 * Unused proofs scheduled for `targetDay` first, then unused proofs from the last 48h.
 * Older unused rows are omitted so Autopilot can fall back to niche sheet tiles.
 */
export function rankOwnerProofPhotos(
  items: readonly ProofScheduleItem[],
  targetDay: string,
  now = Date.now(),
): string[] {
  const day = proofDayKey(targetDay);
  const unused = items.filter((item) => item.url.trim() && isUnused(item));
  const scheduled = unused
    .filter((item) => proofDayKey(item.scheduledFor) === day)
    .sort((a, b) => capturedAt(b) - capturedAt(a));
  const scheduledUrls = new Set(scheduled.map((item) => item.url.trim()));
  const fresh = unused
    .filter((item) => {
      if (scheduledUrls.has(item.url.trim())) return false;
      const scheduledFor = proofDayKey(item.scheduledFor);
      if (scheduledFor && scheduledFor > day) return false;
      const at = capturedAt(item);
      return Number.isFinite(at) && now - at <= PROOF_FRESH_MS && now - at >= 0;
    })
    .sort((a, b) => capturedAt(b) - capturedAt(a));
  const urls: string[] = [];
  const seen = new Set<string>();
  for (const item of [...scheduled, ...fresh]) {
    const url = item.url.trim();
    if (!url || seen.has(url)) continue;
    seen.add(url);
    urls.push(url);
  }
  return urls;
}
