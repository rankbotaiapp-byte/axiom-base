import { assertAutopilotDesk } from "@/lib/axiom/autopilot.server";
import { readModeSnapshot, setOutreachLiveMode, updateTrickleSettings } from "@/lib/axiom/outreach-live-optimizer.server";
import { outreachRouteError } from "../_shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Current Live Outreach Mode, settings, and env readiness (names only, never values). */
export async function GET(request: Request) {
  try {
    await assertAutopilotDesk(request);
    return Response.json({ ok: true, ...(await readModeSnapshot()) });
  } catch (err) {
    return outreachRouteError(err, "Could not read outreach mode.");
  }
}

/**
 * Toggle `outreach_live_mode`. Arming requires RESEND_API_KEY, NEXT_PUBLIC_APP_URL,
 * and OUTREACH_MODE=live; disarming always succeeds and parks trickle follow-ups.
 */
export async function POST(request: Request) {
  try {
    await assertAutopilotDesk(request);
    const body = (await request.json().catch(() => ({}))) as {
      live?: unknown;
      dailyTrickleCap?: unknown;
      trickleIntervalMinutes?: unknown;
      activeSequenceVariant?: unknown;
      plumbingOnly?: unknown;
    };
    if (typeof body.live !== "boolean") {
      // Settings-only save (daily cap / plumbing-only); never changes the live arm.
      const dailyTrickleCap = typeof body.dailyTrickleCap === "number" ? body.dailyTrickleCap : undefined;
      const plumbingOnly = typeof body.plumbingOnly === "boolean" ? body.plumbingOnly : undefined;
      if (dailyTrickleCap === undefined && plumbingOnly === undefined) {
        return Response.json(
          { ok: false, error: "Pass { live: true | false } or { dailyTrickleCap } / { plumbingOnly }." },
          { status: 400 },
        );
      }
      return Response.json({ ok: true, ...(await updateTrickleSettings({ dailyTrickleCap, plumbingOnly })) });
    }
    const snapshot = await setOutreachLiveMode({
      live: body.live,
      dailyTrickleCap: typeof body.dailyTrickleCap === "number" ? body.dailyTrickleCap : undefined,
      trickleIntervalMinutes: typeof body.trickleIntervalMinutes === "number" ? body.trickleIntervalMinutes : undefined,
      activeSequenceVariant: typeof body.activeSequenceVariant === "string" ? body.activeSequenceVariant : undefined,
    });
    return Response.json({ ok: true, ...snapshot });
  } catch (err) {
    return outreachRouteError(err, "Could not change outreach mode.");
  }
}
