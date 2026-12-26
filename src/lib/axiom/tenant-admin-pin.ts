export const TENANT_ADMIN_PIN_LENGTH = 4;
export const TENANT_ADMIN_PASSWORD_MIN = 8;
export const TENANT_ADMIN_PIN_MAX_FAILURES = 5;
export const TENANT_ADMIN_PIN_LOCK_MS = 15 * 60 * 1000;

export function isFourDigitPin(value: string): boolean {
  return /^\d{4}$/.test(value.trim());
}

export function isLegacyAdminPassword(value: string): boolean {
  return value.trim().length >= TENANT_ADMIN_PASSWORD_MIN;
}

export function isAcceptedAdminSecret(value: string): boolean {
  const plain = value.trim();
  return isFourDigitPin(plain) || isLegacyAdminPassword(plain);
}

export function pinLockState(input: {
  failCount: number;
  lockedUntil: string | Date | null | undefined;
  now?: number;
}): { locked: boolean; retryAfterMs: number } {
  const now = input.now ?? Date.now();
  const until = input.lockedUntil ? new Date(input.lockedUntil).getTime() : 0;
  if (Number.isFinite(until) && until > now) {
    return { locked: true, retryAfterMs: until - now };
  }
  if (input.failCount >= TENANT_ADMIN_PIN_MAX_FAILURES && (!until || until > now)) {
    return { locked: true, retryAfterMs: TENANT_ADMIN_PIN_LOCK_MS };
  }
  return { locked: false, retryAfterMs: 0 };
}

export function nextPinFailure(failCount: number, now = Date.now()): {
  failCount: number;
  lockedUntil: Date | null;
} {
  const next = Math.max(0, failCount) + 1;
  if (next >= TENANT_ADMIN_PIN_MAX_FAILURES) {
    return { failCount: next, lockedUntil: new Date(now + TENANT_ADMIN_PIN_LOCK_MS) };
  }
  return { failCount: next, lockedUntil: null };
}
