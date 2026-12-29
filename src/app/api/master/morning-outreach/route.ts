import { AutopilotError } from "@/lib/axiom/autopilot.server";
import { publicJsonError } from "@/lib/axiom/public-api-error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

function fail(err: unknown): Response {
  if (err instanceof AutopilotError) {
    return Response.json({ error: err.message }, { status: err.status });
  }
  return publicJsonError(err, "Morning outreach failed.");
}

export async function GET(request: Request) {
  try {
    const { assertAutopilotDesk } = await import("@/lib/axiom/autopilot.server");
    await assertAutopilotDesk(request);
    const { readMorningOutreachSnapshot } = await import("@/lib/axiom/morning-outreach.server");
    return Response.json({ ok: true, ...(await readMorningOutreachSnapshot(request)) });
  } catch (err) {
    return fail(err);
  }
}

type Body = { action?: unknown };

export async function POST(request: Request) {
  try {
    const { assertAutopilotDesk } = await import("@/lib/axiom/autopilot.server");
    await assertAutopilotDesk(request);
    let body: Body = {};
    try {
      body = (await request.json()) as Body;
    } catch {
      body = {};
    }
    const action = typeof body.action === "string" ? body.action : "";
    if (action === "refresh_batch") {
      const { refreshMorningOutreachBatch } = await import("@/lib/axiom/morning-outreach.server");
      const result = await refreshMorningOutreachBatch(request);
      const { readMorningOutreachSnapshot } = await import("@/lib/axiom/morning-outreach.server");
      const snapshot = await readMorningOutreachSnapshot(request);
      return Response.json({ ok: true, ...result, snapshot });
    }
    if (action === "send_email") {
      const { sendMorningEmailBatch, readMorningOutreachSnapshot } = await import(
        "@/lib/axiom/morning-outreach.server"
      );
      const send = await sendMorningEmailBatch(request);
      const snapshot = await readMorningOutreachSnapshot(request);
      return Response.json({ ok: true, ...send, snapshot });
    }
    if (action === "send_sms") {
      const { sendMorningSmsBatch, readMorningOutreachSnapshot } = await import(
        "@/lib/axiom/morning-outreach.server"
      );
      const send = await sendMorningSmsBatch(request);
      const snapshot = await readMorningOutreachSnapshot(request);
      return Response.json({ ok: true, ...send, snapshot });
    }
    return Response.json({ error: "Unknown action." }, { status: 400 });
  } catch (err) {
    return fail(err);
  }
}