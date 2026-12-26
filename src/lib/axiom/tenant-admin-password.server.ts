import "server-only";

import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { isAcceptedAdminSecret, TENANT_ADMIN_PASSWORD_MIN } from "./tenant-admin-pin";

const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 32 * 1024 * 1024 } as const;
const KEY_LEN = 32;
export { TENANT_ADMIN_PASSWORD_MIN };

export function hashTenantAdminPassword(password: string): string {
  const plain = password.trim();
  if (!isAcceptedAdminSecret(plain)) {
    throw new Error("Use a 4-digit PIN, or a password with at least 8 characters.");
  }
  const salt = randomBytes(16);
  const hash = scryptSync(plain, salt, KEY_LEN, SCRYPT);
  return `scrypt:${salt.toString("base64url")}:${hash.toString("base64url")}`;
}

export function verifyTenantAdminPassword(password: string, stored: string | null | undefined): boolean {
  const plain = password.trim();
  if (!plain || !stored?.startsWith("scrypt:")) return false;
  const parts = stored.split(":");
  if (parts.length !== 3) return false;
  const salt = Buffer.from(parts[1]!, "base64url");
  const expected = Buffer.from(parts[2]!, "base64url");
  if (expected.length !== KEY_LEN) return false;
  const actual = scryptSync(plain, salt, KEY_LEN, SCRYPT);
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}
