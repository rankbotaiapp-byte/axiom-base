import { NextResponse } from "next/server";
import { getSql } from "@/lib/db";
import { cleanShopSlug } from "@/lib/axiom/hydrate-storefront";
import { ownerDeskAuthorized } from "@/lib/axiom/owner-desk-auth.server";
import { shopBySlug } from "@/lib/axiom/proof-portfolio.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const slug = cleanShopSlug(new URL(request.url).searchParams.get("slug") || "");
  if (!slug) return NextResponse.json({ ok: false, error: "slug required" }, { status: 400 });
  if (!(await ownerDeskAuthorized(request, slug))) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const shop = await shopBySlug(slug);
  if (!shop) return NextResponse.json({ ok: false, error: "Shop not found" }, { status: 404 });
  const sql = await getSql();
  const rows = await sql<{
    id: string;
    caption: string;
    status: string;
    asset_id: string | null;
    created_at: string;
  }>`
    select id, caption, status, asset_id, created_at::text
    from shop_social_posts
    where shop_id = ${shop.id} and status in ('pending_approval', 'approved', 'queued')
    order by created_at desc
    limit 24
  `.catch(() => []);
  return NextResponse.json({
    ok: true,
    posts: rows.map((row) => ({
      id: row.id,
      caption: row.caption,
      status: row.status,
      stillUrl: row.asset_id,
      createdAt: row.created_at,
    })),
  });
}

export async function POST(request: Request): Promise<Response> {
  const body = (await request.json().catch(() => null)) as {
    slug?: unknown;
    postId?: unknown;
    action?: unknown;
  } | null;
  const slug = cleanShopSlug(String(body?.slug ?? ""));
  const postId = String(body?.postId ?? "").trim();
  const action = String(body?.action ?? "").trim();
  if (!slug || !postId) return NextResponse.json({ ok: false, error: "Missing post" }, { status: 400 });
  if (!(await ownerDeskAuthorized(request, slug))) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const shop = await shopBySlug(slug);
  if (!shop) return NextResponse.json({ ok: false, error: "Shop not found" }, { status: 404 });
  const next = action === "reject" ? "rejected" : action === "approve" ? "approved" : "";
  if (!next) return NextResponse.json({ ok: false, error: "Unknown action" }, { status: 400 });
  const sql = await getSql();
  await sql`
    update shop_social_posts
    set status = ${next}
    where id = ${postId} and shop_id = ${shop.id}
  `.catch(() => undefined);
  return NextResponse.json({ ok: true, status: next });
}
