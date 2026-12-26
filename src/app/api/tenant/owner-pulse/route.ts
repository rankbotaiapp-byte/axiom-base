import { NextResponse } from "next/server";
import { cleanShopSlug } from "@/lib/axiom/hydrate-storefront";
import { ownerDeskAuthorized } from "@/lib/axiom/owner-desk-auth.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const slug = cleanShopSlug(new URL(request.url).searchParams.get("slug") || "");
  if (!slug) return NextResponse.json({ ok: false, error: "slug required" }, { status: 400 });
  if (!(await ownerDeskAuthorized(request, slug))) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const { loadOwnerDeskPulse } = await import("@/lib/axiom/owner-desk-pulse.server");
  const pulse = await loadOwnerDeskPulse(slug);
  if (!pulse) return NextResponse.json({ ok: false, error: "Shop not found" }, { status: 404 });
  return NextResponse.json({ ok: true, pulse }, { headers: { "Cache-Control": "no-store" } });
}
