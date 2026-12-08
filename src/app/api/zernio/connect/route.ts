import { NextResponse } from "next/server";
import { z } from "zod";
import { publicJsonError } from "@/lib/axiom/public-api-error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const QuerySchema = z.object({
  slug: z.string().min(3).max(80),
  platform: z.enum(["facebook", "instagram", "twitter", "linkedin", "tiktok", "youtube", "threads", "pinterest"]),
  redirectUrl: z.string().url().optional(),
  businessName: z.string().min(1).max(80).optional(),
});

export async function GET(request: Request): Promise<Response> {
  try {
    const url = new URL(request.url);
    const parsed = QuerySchema.safeParse({
      slug: url.searchParams.get("slug"),
      platform: url.searchParams.get("platform"),
      redirectUrl: url.searchParams.get("redirectUrl") || undefined,
      businessName: url.searchParams.get("businessName") || undefined,
    });
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "Invalid connect request." }, { status: 400 });
    }
    const { slug, platform, redirectUrl, businessName } = parsed.data;
    const { zernioConnectUrl } = await import("@/lib/zernio");
    const result = await zernioConnectUrl({
      slug,
      platform,
      redirectUrl,
      businessName: businessName || slug.replace(/-/g, " "),
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Connect failed";
    const code =
      err && typeof err === "object" && "code" in err && typeof err.code === "string" ? err.code : "error";
    return NextResponse.json({ ok: false, error: message, code }, { status: code === "tenant_not_funded" ? 402 : 403 });
  }
}