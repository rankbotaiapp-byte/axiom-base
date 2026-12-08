import { cookies, headers } from "next/headers";
import { runWithAbortBudget } from "@/lib/auth/desk-budget";
import { getSessionUser } from "@/lib/auth/verify.server";
import { verifyMasterPass } from "./master-bypass";
import { MASTER_COOKIE } from "./master-owner";
import { bypassConfigured, bypassSecret, localAutoAttachAllowed, requestHasMasterBypass } from "./master-bypass.server";

async function buildMasterPageRequest(): Promise<Request> {
  const hdrs = await headers();
  const host = hdrs.get("x-forwarded-host")?.split(",")[0]?.trim() ?? hdrs.get("host") ?? "localhost";
  const proto = hdrs.get("x-forwarded-proto")?.split(",")[0]?.trim() ?? "http";
  const forwarded = new Headers();
  hdrs.forEach((value, key) => {
    forwarded.set(key, value);
  });
  if (!forwarded.has("host")) forwarded.set("host", host);
  return new Request(`${proto}://${host}/master`, { headers: forwarded });
}

async function hasValidMasterDeskCookie(): Promise<boolean> {
  const secret = bypassSecret();
  if (!secret) return false;
  const jar = await cookies();
  const raw = jar.get(MASTER_COOKIE)?.value;
  if (!raw) return false;
  let token = raw;
  try {
    token = decodeURIComponent(raw);
  } catch {
    /* use raw */
  }
  try {
    return verifyMasterPass(secret, token, Math.floor(Date.now() / 1000));
  } catch {
    return false;
  }
}

/**
 * True when `/master` may render the dashboard (cookie, dev auto-attach, or platform owner session).
 */
export async function isMasterDeskPageUnlocked(): Promise<boolean> {
  if (await hasValidMasterDeskCookie()) return true;

  const request = await buildMasterPageRequest();
  if (requestHasMasterBypass(request)) return true;
  if (localAutoAttachAllowed(request)) return true;

  if (!bypassConfigured()) {
    try {
      const hdrs = await headers();
      const user = await getSessionUser(undefined, hdrs);
      if (!user) return false;
      const { isPlatformOwner } = await import("./platform-owner.server");
      if (await runWithAbortBudget(() => isPlatformOwner(user.id, user.email))) return true;
      const { localDevAuthAllowed } = await import("@/lib/auth/local-dev-bypass");
      return localDevAuthAllowed();
    } catch {
      return false;
    }
  }

  try {
    const hdrs = await headers();
    const user = await getSessionUser(undefined, hdrs);
    if (!user) return false;
    const { isPlatformOwner } = await import("./platform-owner.server");
    return await runWithAbortBudget(() => isPlatformOwner(user.id, user.email));
  } catch {
    return false;
  }
}