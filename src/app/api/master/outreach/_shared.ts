import { AutopilotError } from "@/lib/axiom/autopilot.server";
import { OutreachOptimizerError } from "@/lib/axiom/outreach-live-optimizer.server";

/** Desk-safe error envelope for the Live Outreach routes. */
export function outreachRouteError(err: unknown, fallback: string): Response {
  if (err instanceof AutopilotError || err instanceof OutreachOptimizerError) {
    const details = err instanceof OutreachOptimizerError ? err.details : undefined;
    return Response.json({ ok: false, error: err.message, ...(details ?? {}) }, { status: err.status });
  }
  console.error("[master/outreach]", err instanceof Error ? err.message.slice(0, 200) : err);
  return Response.json({ ok: false, error: fallback }, { status: 500 });
}
