"use client";

import { getBearerToken } from "@/lib/auth/client";
import { MASTER_KEY_MIN } from "@/lib/axiom/master-owner";

const MASTER_BYPASS_STORAGE = "axiom_master_bypass";
export const MASTER_DESK_REQUEST_TIMEOUT_MS = 60_000;

export function rememberMasterBypassKey(key: string): void {
  const value = key.trim();
  if (value.length < MASTER_KEY_MIN || typeof sessionStorage === "undefined") return;
  sessionStorage.setItem(MASTER_BYPASS_STORAGE, value);
}

export function readMasterBypassKey(): string {
  try {
    return sessionStorage.getItem(MASTER_BYPASS_STORAGE)?.trim() ?? "";
  } catch {
    return "";
  }
}

export function hasStoredMasterBypassKey(): boolean {
  return readMasterBypassKey().length >= MASTER_KEY_MIN;
}

function applyMasterDeskAuthHeaders(headers: Headers): void {
  const bypass = readMasterBypassKey();
  const token = bypass || getBearerToken();
  if (bypass) {
    headers.set("Authorization", `Bearer ${bypass}`);
    headers.set("x-master-key", bypass);
    return;
  }
  if (token) headers.set("Authorization", `Bearer ${token}`);
}

export async function fetchMasterDeskRequest(
  input: RequestInfo | URL,
  init: RequestInit = {},
  timeoutReason = "Master Desk request timed out after 60 seconds",
  timeoutMs = MASTER_DESK_REQUEST_TIMEOUT_MS,
): Promise<Response> {
  if (init.signal) return fetch(input, init);

  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(timeoutReason),
    timeoutMs,
  );
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } catch (err) {
    if (controller.signal.aborted) {
      throw new Error(
        typeof controller.signal.reason === "string" && controller.signal.reason
          ? controller.signal.reason
          : timeoutReason,
      );
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Same-origin desk calls. Cookies ride along; master bypass is sent as Bearer
 * and `x-master-key`. Better Auth bearer (preview only) is attached when
 * present — we never await `getSession()` here so a slow pooler cannot block
 * cookie- or bypass-based master auth.
 */
export async function masterDeskFetch(
  input: string,
  init: RequestInit = {},
  timeout?: { ms: number; reason: string },
): Promise<Response> {
  const headers = new Headers(init.headers);
  applyMasterDeskAuthHeaders(headers);
  return fetchMasterDeskRequest(
    input,
    {
      ...init,
      credentials: "include",
      headers,
    },
    timeout?.reason,
    timeout?.ms,
  );
}

export async function masterDeskError(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: unknown };
    if (typeof body.error === "string" && body.error.trim()) return body.error.trim();
  } catch {
    /* non-JSON denial */
  }
  if (res.status === 401) return "Missing master session";
  if (res.status === 403) return "Email not in MASTER_ADMIN_EMAIL allowlist";
  return `Desk replied ${res.status}.`;
}