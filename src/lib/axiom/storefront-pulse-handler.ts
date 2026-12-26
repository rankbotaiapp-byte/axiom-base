/**
 * Storefront pulse record outcome (pure) — API route maps failures to non-2xx responses.
 */

export type StorefrontPulseRecordResult =
  | { ok: true }
  | { ok: false; httpStatus: 500; error: "pulse_record_failed"; detail: string };

export async function runStorefrontPulseRecord(record: () => Promise<unknown>): Promise<StorefrontPulseRecordResult> {
  try {
    await record();
    return { ok: true };
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      httpStatus: 500,
      error: "pulse_record_failed",
      detail: detail.slice(0, 240),
    };
  }
}