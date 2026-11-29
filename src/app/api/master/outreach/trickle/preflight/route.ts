import { assertAutopilotDesk } from "@/lib/axiom/autopilot.server";
import { preflightTrickleBatch } from "@/lib/axiom/outreach-live-optimizer.server";
import { outreachRouteError } from "../../_shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Step 2 ("Load Trickle"): read-only batch preflight. Requires Step 1 (LIVE MODE),
 * excludes 555 / opted-out / quarantined leads, respects daily_trickle_cap and
 * trickle_interval_minutes, reports the weekday 9 AM–4 PM PT window, and returns a
 * short-lived signed ticket that Step 3 (POST /api/master/outreach/trickle) requires.
 * Writes nothing and sends nothing.
 */
export async function POST(request: Request) {
  try {
    await assertAutopilotDesk(request);
    const body = (await request.json().catch(() => ({}))) as { size?: unknown };
    const preflight = await preflightTrickleBatch({
      size: typeof body.size === "number" ? body.size : undefined,
    });
    return Response.json({ ok: true, preflight });
  } catch (err) {
    return outreachRouteError(err, "Trickle preflight failed.");
  }
}
