import { requireCronSecret } from "@/lib/axiom/cron-auth.server";
import { stageDailyBriefDrafts } from "@/lib/axiom/daily-brief.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Daily: build each shop's area/niche brief, pick a matching collage tile, and stage one
 * funnel-tagged draft as pending_approval. Sends nothing. `?dry=1` plans without writing.
 */
async function run(request: Request): Promise<Response> {
  const denied = requireCronSecret(request);
  if (denied) return denied;
  const url = new URL(request.url);
  const result = await stageDailyBriefDrafts({ origin: url.origin, dryRun: url.searchParams.get("dry") === "1" });
  return Response.json({ ok: true, ...result });
}

export async function GET(request: Request) {
  return run(request);
}

export async function POST(request: Request) {
  return run(request);
}
