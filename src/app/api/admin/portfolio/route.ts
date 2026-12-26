import { NextResponse } from "next/server";
import { cleanShopSlug } from "@/lib/axiom/hydrate-storefront";
import {
  listShopPortfolioRows,
  persistPortfolioProof,
  removeShopPortfolioItem,
  shopBySlug,
} from "@/lib/axiom/proof-portfolio.server";
import { tenantAdminSessionValid } from "@/lib/axiom/tenant-admin-session.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function authorizeWrite(request: Request, slug: string): Promise<boolean> {
  if (await tenantAdminSessionValid(slug)) return true;
  try {
    const { userIdFromUpload } = await import("@/lib/axiom/hero-video.server");
    await userIdFromUpload(request);
    return true;
  } catch {
    return false;
  }
}

export async function GET(request: Request) {
  const slug = cleanShopSlug(new URL(request.url).searchParams.get("slug") || "");
  if (!slug) return NextResponse.json({ ok: false, error: "Unknown shop" }, { status: 400 });
  const items = await listShopPortfolioRows(slug);
  return NextResponse.json({ ok: true, items });
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    slug?: unknown;
    imageUrl?: unknown;
    caption?: unknown;
    employeeId?: unknown;
    scheduledFor?: unknown;
  } | null;
  const slug = cleanShopSlug(String(body?.slug ?? ""));
  if (!slug) return NextResponse.json({ ok: false, error: "Unknown shop" }, { status: 400 });
  if (!(await authorizeWrite(request, slug))) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const shop = await shopBySlug(slug);
  if (!shop) return NextResponse.json({ ok: false, error: "Shop not found" }, { status: 404 });
  try {
    const item = await persistPortfolioProof({
      shopId: shop.id,
      slug: shop.slug,
      employeeId: typeof body?.employeeId === "string" ? body.employeeId : null,
      imageUrl: String(body?.imageUrl ?? ""),
      caption: typeof body?.caption === "string" ? body.caption : "",
      scheduledFor: body?.scheduledFor ?? "today",
    });
    const { revalidateShopStorefront } = await import("@/lib/axiom/revalidate-storefront.server");
    await revalidateShopStorefront(shop.slug);
    return NextResponse.json({ ok: true, item });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Could not save that photo" },
      { status: 400 },
    );
  }
}

export async function DELETE(request: Request) {
  const body = (await request.json().catch(() => null)) as { slug?: unknown; id?: unknown } | null;
  const slug = cleanShopSlug(String(body?.slug ?? ""));
  const id = String(body?.id ?? "").trim();
  if (!slug || !id) return NextResponse.json({ ok: false, error: "Unknown shop" }, { status: 400 });
  if (!(await authorizeWrite(request, slug))) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  await removeShopPortfolioItem(slug, id);
  const { revalidateShopStorefront } = await import("@/lib/axiom/revalidate-storefront.server");
  await revalidateShopStorefront(slug);
  return NextResponse.json({ ok: true });
}
