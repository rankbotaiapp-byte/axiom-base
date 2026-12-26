/**
 * Deposit-hold appointment insert policy (pure). Attribution must not be dropped on schema fallback.
 */

export function sqlErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** Retry without is_simulated only when that column is missing — never strip attribution_json. */
export function shouldRetryAppointmentInsertWithoutIsSimulated(err: unknown): boolean {
  return /is_simulated/i.test(sqlErrorMessage(err));
}

export type DepositAppointmentPersistOutcome =
  | { ok: true }
  | { ok: false; code: "insert_failed"; message: string };

export type DepositAppointmentInsertRunner = (includeIsSimulated: boolean) => Promise<void>;

/**
 * Tries full row (with is_simulated), then retries without is_simulated if that column is absent.
 * Never attempts an insert path that omits attribution_json.
 */
export async function persistDepositAppointmentWithAttribution(
  runInsert: DepositAppointmentInsertRunner,
): Promise<DepositAppointmentPersistOutcome> {
  try {
    await runInsert(true);
    return { ok: true };
  } catch (first) {
    if (!shouldRetryAppointmentInsertWithoutIsSimulated(first)) {
      return { ok: false, code: "insert_failed", message: sqlErrorMessage(first).slice(0, 240) };
    }
    try {
      await runInsert(false);
      return { ok: true };
    } catch (second) {
      return { ok: false, code: "insert_failed", message: sqlErrorMessage(second).slice(0, 240) };
    }
  }
}