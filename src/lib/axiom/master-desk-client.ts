"use client";

import { authClient, getBearerToken } from "@/lib/auth/client";
import { MASTER_KEY_MIN } from "@/lib/axiom/master-owner";

const MASTER_BYPASS_STORAGE = "axiom_master_bypass";
const MASTER_DESK_REQUEST_TIMEOUT_MS = 60_000;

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

/** Same-origin desk calls. Cookies ride along; master bypass key or Better Auth token is sent as Bearer. */
export async function masterDeskFetch(
  input: string,
  init: RequestInit = {},
  timeout?: { ms: number; reason: string },
): Promise<Response> {
  const headers = new Headers(init.headers);
  const bypass = readMasterBypassKey();
  let token = bypass || getBearerToken();
  if (!token) {
    try {
      const session = await authClient.getSession();
      token = session.data?.session?.token ?? null;
    } catch {
      token = null;
    }
  }
  if (token) headers.set("Authorization", `Bearer ${token}`);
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
