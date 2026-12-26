import { publicJsonError } from "@/lib/axiom/public-api-error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Master-only Zernio fleet status + cross-tenant social post queue (no tenant admin surface). */
export async function GET(request: Request) {
  try {
    const { readMasterZernioFleet } = await import("@/lib/axiom/master-zernio-fleet.server");
    return Response.json(await readMasterZernioFleet(request));
  } catch (err) {
    return publicJsonError(err, "Could not load Zernio fleet");
  }
}

export async function POST(request: Request) {
  try {
    const body = ((await request.json().catch(() => ({}))) ?? {}) as {
      action?: unknown;
      postId?: unknown;
      shopId?: unknown;
    };
    const { readMasterZernioFleet, retryFailedSocialPost } = await import(
      "@/lib/axiom/master-zernio-fleet.server"
    );
    if (body.action !== "retry") {
      return Response.json({ error: "action must be retry" }, { status: 400 });
    }
    await retryFailedSocialPost(request, {
      postId: String(body.postId ?? ""),
      shopId: String(body.shopId ?? ""),
    });
    return Response.json(await readMasterZernioFleet(request));
  } catch (err) {
    return publicJsonError(err, "Could not update social post");
  }
}