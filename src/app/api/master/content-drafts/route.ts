import { decideContentDraft, listContentDrafts, stageContentDrafts } from "@/lib/axiom/daily-cockpit.server";
import { outreachRouteError } from "../outreach/_shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Approval-gated content queue (auto_approve = false). Nothing here posts anywhere on its own. */
export async function GET(request: Request) {
  try {
    return Response.json({ ok: true, drafts: await listContentDrafts(request) });
  } catch (err) {
    return outreachRouteError(err, "Could not read content drafts.");
  }
}

export async function POST(request: Request) {
  try {
    const body = ((await request.json().catch(() => ({}))) ?? {}) as { action?: unknown; id?: unknown };
    if (body.action === "stage") {
      return Response.json({ ok: true, drafts: await stageContentDrafts(request) });
    }
    const id = typeof body.id === "string" ? body.id : "";
    return Response.json({ ok: true, draft: await decideContentDraft(request, id, body.action) });
  } catch (err) {
    return outreachRouteError(err, "Could not update the draft.");
  }
}
