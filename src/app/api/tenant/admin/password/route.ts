import { NextResponse } from "next/server";
import { z } from "zod";
import { getSql } from "@/lib/db";
import { cleanShopSlug } from "@/lib/axiom/hydrate-storefront";
import {
  hashTenantAdminPassword,
  TENANT_ADMIN_PASSWORD_MIN,
} from "@/lib/axiom/tenant-admin-password.server";
import { tenantAdminSessionValid } from "@/lib/axiom/tenant-admin-session.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({
  slug: z.string().min(2).max(80),
  password: z.string().min(TENANT_ADMIN_PASSWORD_MIN).max(200),
});

export async function POST(request: Request) {
  const json = (await request.json().catch(() => null)) as unknown;
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Invalid password payload." }, { status: 400 });
  }
  const slug = cleanShopSlug(parsed.data.slug);
  const sessionOk = await tenantAdminSessionValid(slug);
  if (!sessionOk) {
    return NextResponse.json({ ok: false, error: "Session expired. Use the link from checkout SMS." }, { status: 401 });
  }
  let hash: string;
  try {
    hash = hashTenantAdminPassword(parsed.data.password);
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Password rejected." },
      { status: 400 },
    );
  }
  const sql = await getSql();
  const rows = await sql<{ id: string }>`
    update shops
    set admin_password_hash = ${hash},
        admin_password_set_at = now()
    where slug = ${slug}
      and admin_password_hash is null
    returning id
  `.catch(() => []);
  if (!rows[0]) {
    return NextResponse.json({ ok: false, error: "Password already set or shop not found." }, { status: 409 });
  }
  return NextResponse.json({ ok: true, slug });
}