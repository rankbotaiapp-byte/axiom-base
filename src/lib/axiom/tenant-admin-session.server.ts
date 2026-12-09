import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import type { NextResponse } from "next/server";
import { cleanShopSlug } from "./hydrate-storefront";
import { verifyMasterPass } from "./master-bypass";

export const TENANT_ADMIN_COOKIE = "axiom_tenant_admin";
export const TENANT_ADMIN_SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 90;

function sessionSecret(): string {
  const raw =
    process.env.TENANT_ADMIN_SESSION_SECRET?.trim() ||
    process.env.MASTER_ADMIN_BYPASS_KEY?.trim() ||
    process.env.BETTER_AUTH_SECRET?.trim() ||
    "";
  if (!raw || raw.length < 16) return "";
  return raw;
}

function signTenantPass(secret: string, slug: string, expSeconds: number): string {
  const payload = `v1.${slug}.${expSeconds}`;
  const mac = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${mac}`;
}

export function verifyTenantAdminPass(secret: string, slug: string, token: string, nowSeconds: number): boolean {
  const parts = token.split(".");
  if (parts.length !== 4) return false;
  const [version, tokenSlug, expRaw, mac] = parts;
  if (version !== "v1" || tokenSlug !== slug || !expRaw || !mac) return false;
  if (!/^\d+$/.test(expRaw)) return false;
  const exp = Number(expRaw);
  if (!Number.isSafeInteger(exp) || exp <= nowSeconds) return false;
  const expected = createHmac("sha256", secret).update(`v1.${slug}.${expRaw}`).digest("base64url");
  const left = Buffer.from(mac);
  const right = Buffer.from(expected);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function attachTenantAdminSessionCookie(
  response: NextResponse,
  request: Request,
  slug: string,
  maxAgeSeconds = TENANT_ADMIN_SESSION_MAX_AGE_SECONDS,
): boolean {
  const secret = sessionSecret();
  const key = cleanShopSlug(slug);
  if (!secret || !key) return false;
  const exp = Math.floor(Date.now() / 1000) + maxAgeSeconds;
  const forwarded = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const secure = forwarded ? forwarded === "https" : new URL(request.url).protocol === "https:";
  response.cookies.set(TENANT_ADMIN_COOKIE, signTenantPass(secret, key, exp), {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production" ? true : secure,
    maxAge: maxAgeSeconds,
  });
  return true;
}

export function clearTenantAdminSessionCookie(response: NextResponse): void {
  response.cookies.set(TENANT_ADMIN_COOKIE, "", {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 0,
  });
}

export async function tenantAdminSessionValid(slug: string, token?: string | null): Promise<boolean> {
  const secret = sessionSecret();
  const key = cleanShopSlug(slug);
  if (!secret || !key) return false;
  let value = token?.trim() || "";
  if (!value) {
    const jar = await cookies();
    value = jar.get(TENANT_ADMIN_COOKIE)?.value || "";
  }
  if (!value) return false;
  const now = Math.floor(Date.now() / 1000);
  return verifyTenantAdminPass(secret, key, value, now);
}

/** Legacy master cookie does not grant tenant desk access. */
export function assertNotMasterCookie(token: string): boolean {
  const secret = process.env.MASTER_ADMIN_BYPASS_KEY?.trim() || "";
  if (!secret || !token) return true;
  const now = Math.floor(Date.now() / 1000);
  return !verifyMasterPass(secret, token, now);
}