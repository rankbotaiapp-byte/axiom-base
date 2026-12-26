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
  const profileRows = await sql<{ trade_profile: string | null }>`
    select trade_profile from shops where id = ${shop.id} limit 1
  `.catch(() => []);
  const { loadOwnerProofChannelDesk } = await import("@/lib/axiom/owner-proof-desk.server");
  const desk = await loadOwnerProofChannelDesk(shop.id, profileRows[0]?.trade_profile ?? null);
  return NextResponse.json({
    ok: true,
    posts: desk.posts,
    channels: { allowed: desk.allowed, blocked: desk.blocked },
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
  const profileRows = await sql<{ trade_profile: string | null }>`
    select trade_profile from shops where id = ${shop.id} limit 1
  `.catch(() => []);
  const { loadOwnerProofChannelDesk } = await import("@/lib/axiom/owner-proof-desk.server");
  const desk = await loadOwnerProofChannelDesk(shop.id, profileRows[0]?.trade_profile ?? null);
  const target = desk.posts.find((row) => row.id === postId);
  if (action === "approve" && target && target.channelReady.length === 0) {
    return NextResponse.json(
      {
        ok: false,
        error: "Connect Facebook, Instagram, or GBP before approving this post.",
        channels: { allowed: desk.allowed, blocked: desk.blocked },
      },
      { status: 409 },
    );
  }
  await sql`
    update shop_social_posts
    set status = ${next},
        last_error = ${next === "approved" ? "" : "owner_rejected"}
    where id = ${postId} and shop_id = ${shop.id}
  `.catch(() => undefined);
  return NextResponse.json({
    ok: true,
    status: next,
    channels: { allowed: desk.allowed, blocked: desk.blocked },
  });
}