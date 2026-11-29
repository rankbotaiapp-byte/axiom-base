import { assertAutopilotDesk } from "@/lib/axiom/autopilot.server";
import { listInteractionEvents } from "@/lib/axiom/outreach-live-optimizer.server";
import { outreachRouteError } from "../_shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Live Interaction Feed. `?since=<iso>` returns only newer rows; simulated rows hidden unless `?sim=1`. */
export async function GET(request: Request) {
  try {
    await assertAutopilotDesk(request);
    const url = new URL(request.url);
    const feed = await listInteractionEvents({
      since: url.searchParams.get("since") || undefined,
      limit: Number(url.searchParams.get("limit") || 50),
      includeSimulated: url.searchParams.get("sim") === "1",
    });
    return Response.json({ ok: true, ...feed, serverTime: new Date().toISOString() });
  } catch (err) {
    return outreachRouteError(err, "Could not read interaction feed.");
  }
}
