import { requireCronSecret } from "@/lib/axiom/cron-auth.server";
import { runSundayApprovalNudges } from "@/lib/axiom/demand-radar.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function run(request: Request): Promise<Response> {
  const denied = requireCronSecret(request);
  if (denied) return denied;
  const origin = new URL(request.url).origin;
  const result = await runSundayApprovalNudges(origin);
  return Response.json({ ok: true, ...result });
}

export async function GET(request: Request) {
  return run(request);
}

export async function POST(request: Request) {
  return run(request);
}
