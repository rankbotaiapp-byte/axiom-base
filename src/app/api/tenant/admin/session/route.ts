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

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const loginSchema = z.object({
  slug: z.string().min(2).max(80),
  password: z.string().min(1).max(200),
});

export async function GET(request: Request) {
  const slug = cleanShopSlug(new URL(request.url).searchParams.get("slug") || "");
  if (!slug) return NextResponse.json({ ok: false }, { status: 400 });
  const sql = await getSql();
  const rows = await sql<{ admin_password_hash: string | null }>`
    select admin_password_hash from shops where slug = ${slug} limit 1
  `.catch(() => []);
  const sessionOk = await tenantAdminSessionValid(slug);
  return NextResponse.json({
    ok: true,
    slug,
    sessionOk,
    hasPassword: Boolean(rows[0]?.admin_password_hash),
    needsPasswordSetup: sessionOk && !rows[0]?.admin_password_hash,
  });
}

export async function POST(request: Request) {
  const json = (await request.json().catch(() => null)) as unknown;
  const parsed = loginSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Invalid login payload." }, { status: 400 });
  }
  const slug = cleanShopSlug(parsed.data.slug);
  const sql = await getSql();
  const rows = await sql<{ admin_password_hash: string | null }>`
    select admin_password_hash from shops where slug = ${slug} limit 1
  `.catch(() => []);
  const hash = rows[0]?.admin_password_hash;
  if (!hash) {
    return NextResponse.json({ ok: false, error: "Set a password from your welcome link first." }, { status: 403 });
  }
  if (!verifyTenantAdminPassword(parsed.data.password, hash)) {
    return NextResponse.json({ ok: false, error: "Incorrect password." }, { status: 401 });
  }
  const response = NextResponse.json({ ok: true, slug });
  attachTenantAdminSessionCookie(response, request, slug);
  return response;
}

export async function DELETE() {
  const response = NextResponse.json({ ok: true });
  clearTenantAdminSessionCookie(response);
  return response;
}