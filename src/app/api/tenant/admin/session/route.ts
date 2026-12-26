import { NextResponse } from "next/server";
import { z } from "zod";
import { getSql } from "@/lib/db";
import { cleanShopSlug } from "@/lib/axiom/hydrate-storefront";
import { verifyTenantAdminPassword } from "@/lib/axiom/tenant-admin-password.server";
import {
  attachTenantAdminSessionCookie,
  clearTenantAdminSessionCookie,
  tenantAdminSessionValid,
} from "@/lib/axiom/tenant-admin-session.server";
import { clearPinFailures, readPinLock, recordPinFailure } from "@/lib/axiom/tenant-admin-lockout.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const loginSchema = z.object({
  slug: z.string().min(2).max(80),
  password: z.string().min(1).max(200),
});

async function firstShopForAdmin(
  request: Request,
): Promise<{ slug: string; admin_password_hash: string | null } | null> {
  try {
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const user = await getSessionUser(undefined, request.headers);
    const userId = user?.id || "";
    if (!userId) return null;
    const sql = await getSql();
    const rows = await sql<{ slug: string; admin_password_hash: string | null }>`
      select slug, admin_password_hash from shops where owner_user_id = ${userId} order by created_at asc limit 1
    `.catch(() => []);
    return rows[0] ?? null;
  } catch {
    return null;
  }
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  let slug = cleanShopSlug(url.searchParams.get("slug") || "");
  const sql = await getSql();
  if (!slug && url.searchParams.get("fromAdmin") === "1") {
    const shop = await firstShopForAdmin(request);
    slug = shop?.slug || "";
    if (!slug) {
      return NextResponse.json({ ok: true, slug: "", sessionOk: false, hasPassword: false });
    }
  }
  if (!slug) return NextResponse.json({ ok: false }, { status: 400 });
  const rows = await sql<{ admin_password_hash: string | null }>`
    select admin_password_hash from shops where slug = ${slug} limit 1
  `.catch(() => []);
  const sessionOk = await tenantAdminSessionValid(slug);
  return NextResponse.json({
    ok: true,
    slug,
    sessionOk,
    hasPassword: Boolean(rows[0]?.admin_password_hash),
    needsPasswordSetup: Boolean(rows[0]) && !rows[0]?.admin_password_hash,
  });
}

export async function POST(request: Request) {
  const json = (await request.json().catch(() => null)) as unknown;
  const parsed = loginSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Invalid login payload." }, { status: 400 });
  }
  const slug = cleanShopSlug(parsed.data.slug);
  const lock = await readPinLock(slug);
  if (lock.locked) {
    return NextResponse.json(
      { ok: false, error: "Too many PIN attempts. Try again later." },
      { status: 429 },
    );
  }
  const sql = await getSql();
  const rows = await sql<{ admin_password_hash: string | null }>`
    select admin_password_hash from shops where slug = ${slug} limit 1
  `.catch(() => []);
  const hash = rows[0]?.admin_password_hash;
  if (!hash) {
    return NextResponse.json({ ok: false, error: "Set a PIN from your welcome link first." }, { status: 403 });
  }
  if (!verifyTenantAdminPassword(parsed.data.password, hash)) {
    const failed = await recordPinFailure(slug);
    return NextResponse.json(
      {
        ok: false,
        error: failed.locked ? "Too many PIN attempts. Try again later." : "Incorrect PIN.",
      },
      { status: failed.locked ? 429 : 401 },
    );
  }
  await clearPinFailures(slug);
  const response = NextResponse.json({ ok: true, slug });
  attachTenantAdminSessionCookie(response, request, slug);
  return response;
}

export async function DELETE() {
  const response = NextResponse.json({ ok: true });
  clearTenantAdminSessionCookie(response);
  return response;
}
