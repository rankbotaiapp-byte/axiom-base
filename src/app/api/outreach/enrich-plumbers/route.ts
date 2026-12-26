import { AutopilotError, assertAutopilotDesk } from "@/lib/axiom/autopilot.server";
import { EnrichmentError, enrichPendingPlumbers } from "@/lib/axiom/plumber-enrichment.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Daily plumber pre-send enrichment. Vercel cron (CRON_SECRET bearer) or the /master
 * desk session. `?limit=` (default 20, max 50); `?dryRun=1` finds and grades photos
 * without calling Replicate or writing anything.
 */
async function handle(request: Request): Promise<Response> {
  try {
    await assertAutopilotDesk(request);
    const url = new URL(request.url);
    const body =
      request.method === "POST"
        ? ((await request.json().catch(() => ({}))) as { limit?: unknown; dryRun?: unknown; slug?: unknown })
        : {};
    const result = await enrichPendingPlumbers({
      limit: url.searchParams.get("limit") ?? body.limit,
      dryRun: url.searchParams.get("dryRun") === "1" || body.dryRun === true,
      slug: url.searchParams.get("slug") ?? body.slug,
    });
    return Response.json({ ok: true, ...result });
  } catch (err) {
    if (err instanceof AutopilotError || err instanceof EnrichmentError) {
      return Response.json({ ok: false, error: err.message }, { status: err.status });
    }
    console.error("[enrich-plumbers]", err instanceof Error ? err.message.slice(0, 200) : err);
    return Response.json({ ok: false, error: "Enrichment run failed." }, { status: 500 });
  }
}

export async function GET(request: Request) {
  return handle(request);
}

export async function POST(request: Request) {
  return handle(request);
}
