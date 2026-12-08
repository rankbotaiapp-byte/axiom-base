import { NextResponse } from "next/server";
import { refreshCustomDomainStatus } from "@/lib/axiom/custom-domain.server";
import { publicJsonError } from "@/lib/axiom/public-api-error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    const url = new URL(request.url);
    const shopSlug = (url.searchParams.get("shopSlug") || url.searchParams.get("shop") || "").trim();
    if (shopSlug.length < 3) {
      return NextResponse.json({ ok: false, error: "shopSlug required" }, { status: 400 });
    }
    const status = await refreshCustomDomainStatus(request, shopSlug);
    return NextResponse.json({ ok: true, ...status });
  } catch (err) {
    return publicJsonError(err, "Could not read domain status");
  }
}