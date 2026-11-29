import { assertAutopilotDesk } from "@/lib/axiom/autopilot.server";
import {
  fireTrickleBatch,
  readModeSnapshot,
  readTrickleStatus,
  tickTrickleQueue,
} from "@/lib/axiom/outreach-live-optimizer.server";
import { outreachRouteError } from "../_shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Queue status + countdown. Each poll also releases at most one due send
 * (the daily Vercel cron alone cannot pace an 8-minute trickle).
 */
export async function GET(request: Request) {
  try {
    await assertAutopilotDesk(request);
    await tickTrickleQueue();
    const [status, mode] = await Promise.all([readTrickleStatus(), readModeSnapshot()]);
    return Response.json({
      ok: true,
      status,
      label: mode.label,
      firing: mode.firing,
      window: mode.window,
      dailyTrickleCap: mode.settings.dailyTrickleCap,
      trickleIntervalMinutes: mode.settings.trickleIntervalMinutes,
      activeSequenceVariant: mode.settings.activeSequenceVariant,
    });
  } catch (err) {
    return outreachRouteError(err, "Could not read trickle status.");
  }
}

/**
 * Step 3 ("LIVE TO FIRE"). Requires LIVE MODE (Step 1) and a fresh signed ticket from
 * POST ./preflight (Step 2), bound to the current arm and cap/interval. Queues the
 * preflighted batch (Touch 1 paced by the interval, Touch 2/3 at +3d/+7d) and stamps
 * trickle_fired_at so the queue processor starts releasing sends.
 */
export async function POST(request: Request) {
  try {
    await assertAutopilotDesk(request);
    const body = (await request.json().catch(() => ({}))) as { ticket?: unknown };
    const result = await fireTrickleBatch({
      ticket: body.ticket,
      origin: new URL(request.url).origin,
    });
    await tickTrickleQueue();
    const mode = await readModeSnapshot();
    return Response.json({ ok: true, ...result, status: await readTrickleStatus(), firing: mode.firing });
  } catch (err) {
    return outreachRouteError(err, "Trickle batch failed.");
  }
}
