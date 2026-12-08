"use client";

import {
  fetchMasterDeskRequest,
  hasStoredMasterBypassKey,
  MASTER_DESK_REQUEST_TIMEOUT_MS,
  masterDeskError,
  readMasterBypassKey,
  rememberMasterBypassKey,
} from "./master-desk-client";

export type MasterSessionState = {
  attached: boolean;
  configured: boolean;
  access: "bypass" | "session" | "signed-out";
};

function bypassSessionState(configured = true): MasterSessionState {
  return { attached: true, configured, access: "bypass" };
}

function sessionHeaders(): Headers {
  const headers = new Headers();
  const bypass = readMasterBypassKey();
  if (bypass) {
    headers.set("Authorization", `Bearer ${bypass}`);
    headers.set("x-master-key", bypass);
  }
  return headers;
}

export async function fetchMasterSession(): Promise<MasterSessionState> {
  const storedBypass = hasStoredMasterBypassKey();
  const headers = sessionHeaders();
  const timeoutMs = storedBypass ? MASTER_DESK_REQUEST_TIMEOUT_MS : 4_000;
  const timeoutReason = storedBypass
    ? "Master session check timed out"
    : "Master session check timed out after 4 seconds";

  try {
    const res = await fetchMasterDeskRequest(
      "/api/master/session",
      {
        credentials: "include",
        headers,
      },
      timeoutReason,
      timeoutMs,
    );
    const body = (await res.json().catch(() => ({}))) as Partial<MasterSessionState> & {
      error?: string;
      bypass?: boolean;
    };
    if (storedBypass && (body.bypass === true || body.access === "bypass")) {
      return bypassSessionState(body.configured === true);
    }
    if (storedBypass && !res.ok && (res.status === 503 || res.status >= 500)) {
      return bypassSessionState(body.configured === true);
    }
    return {
      attached: body.attached === true,
      configured: body.configured === true,
      access: body.access === "bypass" || body.access === "session" ? body.access : "signed-out",
    };
  } catch (err) {
    if (storedBypass) return bypassSessionState(true);
    throw err;
  }
}

/**
 * Attach via HttpOnly cookie only — does not write the key to sessionStorage.
 * Use on System Settings where we promise keys never persist in the browser.
 */
export async function attachMasterSessionCookieOnly(
  key: string,
  opts: { unlock?: boolean } = {},
): Promise<MasterSessionState> {
  const trimmed = key.trim();
  const res = await fetchMasterDeskRequest(
    "/api/master/session",
    {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ key: trimmed, unlock: opts.unlock === true }),
    },
    "Master session attach timed out after 15 seconds",
    15_000,
  );
  if (!res.ok) throw new Error(await masterDeskError(res));
  const body = (await res.json().catch(() => ({}))) as Partial<MasterSessionState>;
  return {
    attached: body.attached === true,
    configured: body.configured === true,
    access: "bypass",
  };
}

/** `unlock` = the `/master?unlock=` bookmark: server sets a 30-day HttpOnly pass. */
export async function claimMasterSession(key: string, opts: { unlock?: boolean } = {}): Promise<MasterSessionState> {
  const trimmed = key.trim();
  const headers = new Headers({ "content-type": "application/json" });
  if (trimmed) {
    headers.set("Authorization", `Bearer ${trimmed}`);
    headers.set("x-master-key", trimmed);
  }
  const res = await fetchMasterDeskRequest(
    "/api/master/session",
    {
      method: "POST",
      credentials: "include",
      headers,
      body: JSON.stringify({ key: trimmed, unlock: opts.unlock === true }),
    },
    "Master session attach timed out after 15 seconds",
    15_000,
  );
  if (!res.ok) throw new Error(await masterDeskError(res));
  rememberMasterBypassKey(trimmed);
  return bypassSessionState(true);
}

export async function clearMasterSession(): Promise<void> {
  await fetchMasterDeskRequest(
    "/api/master/session",
    {
      method: "DELETE",
      credentials: "include",
    },
    "Master session lock timed out",
    8_000,
  );
}