import { publicJsonError } from "@/lib/axiom/public-api-error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const platform = url.searchParams.get("platform") ?? "";
    const shop = url.searchParams.get("shop") ?? url.searchParams.get("shopId") ?? "";
    const ownerOpsToken = url.searchParams.get("owner_ops") ?? "";
    const { socialConnectUrl } = await import("@/lib/axiom/social-oauth.server");
    const started = await socialConnectUrl({
      origin: url.origin,
      platform,
      shop,
      ownerOpsToken: ownerOpsToken || undefined,
    });
    return Response.redirect(started.url, 302);
  } catch (err) {
    return publicJsonError(err, "OAuth did not start");
  }
}
