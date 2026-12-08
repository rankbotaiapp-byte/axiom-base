import { NextResponse } from "next/server";
import { checkTenantSlugAvailability } from "@/lib/axiom/custom-domain.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const slug = url.searchParams.get("slug") || "";
  const current = url.searchParams.get("shop") || url.searchParams.get("shopSlug") || undefined;
  const result = await checkTenantSlugAvailability(slug, current);
  return NextResponse.json({
    ok: true,
    available: result.available,
    reason: result.reason ?? null,
  });
}