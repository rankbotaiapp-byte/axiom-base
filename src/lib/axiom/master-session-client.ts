"use client";

import {
  fetchMasterDeskRequest,
  masterDeskError,
  readMasterBypassKey,
  rememberMasterBypassKey,
} from "./master-desk-client";

export type MasterSessionState = {
  attached: boolean;
  configured: boolean;
  access: "bypass" | "session" | "signed-out";
};

export async function fetchMasterSession(): Promise<MasterSessionState> {
  const headers = new Headers();
  const bypass = readMasterBypassKey();
  if (bypass) headers.set("Authorization", `Bearer ${bypass}`);
  const res = await fetchMasterDeskRequest("/api/master/session", {
    credentials: "include",
    headers,
  }, "Master session check timed out after 15 seconds", 15_000);
  const body = (await res.json().catch(() => ({}))) as Partial<MasterSessionState> & { error?: string };
  return {
    attached: body.attached === true,
    configured: body.configured === true,
    access: body.access === "bypass" || body.access === "session" ? body.access : "signed-out",
  };
}

/** `unlock` = the `/master?unlock=` bookmark: server sets a 30-day HttpOnly pass. */
export async function claimMasterSession(key: string, opts: { unlock?: boolean } = {}): Promise<MasterSessionState> {
  const res = await fetchMasterDeskRequest("/api/master/session", {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ key, unlock: opts.unlock === true }),
  }, "Master session attach timed out after 15 seconds", 15_000);
  if (!res.ok) throw new Error(await masterDeskError(res));
  rememberMasterBypassKey(key);
  return {
    attached: true,
    configured: true,
    access: "bypass",
  };
}
