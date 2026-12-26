import { assertHostedDatabaseLive, getSql } from "@/lib/db";
import { assertMasterDesk } from "@/lib/axiom/business-lookup.server";
import { CONTENT_STATES, decideContentPost, readContentQueue } from "@/lib/axiom/master-content-queue.server";
import { publicJsonError } from "@/lib/axiom/public-api-error";
import { resolvePublicAppOrigin } from "@/lib/axiom/public-app-url";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    await assertMasterDesk(request);
    const url = new URL(request.url);
    const status = url.searchParams.get("status");
    if (status !== null && !CONTENT_STATES.some((state) => state === status)) {
      return Response.json({ error: "Unknown content status." }, { status: 400 });
    }
    await assertHostedDatabaseLive();
    const queue = await readContentQueue(await getSql(), resolvePublicAppOrigin(url.origin), status);
    return Response.json(queue, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    return publicJsonError(err, "Content queue unavailable");
  }
}

export async function POST(request: Request) {
  try {
    await assertMasterDesk(request);
    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    const action = body?.action;
    const postId = typeof body?.postId === "string" ? body.postId.trim() : "";
    const shopId = typeof body?.shopId === "string" ? body.shopId.trim() : "";
    if (!postId || !shopId || (action !== "approve" && action !== "reject" && action !== "retry")) {
      return Response.json({ error: "Provide postId, shopId and approve, reject or retry." }, { status: 400 });
    }
    await assertHostedDatabaseLive();
    const status = await decideContentPost(await getSql(), action, postId, shopId);
    if (!status) {
      return Response.json({ error: "Post not found or no longer eligible. Refresh the queue." }, { status: 409 });
    }
    return Response.json({ postId, shopId, status });
  } catch (err) {
    return publicJsonError(err, "Could not update the post");
  }
}
