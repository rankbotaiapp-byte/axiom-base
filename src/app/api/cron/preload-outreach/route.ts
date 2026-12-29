export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

async function run(request: Request): Promise<Response> {
  const { requireCronSecret } = await import("@/lib/axiom/cron-auth.server");
  const denied = requireCronSecret(request);
  if (denied) return denied;
  const { preloadMorningOutreachBatch } = await import("@/lib/axiom/morning-outreach.server");
  const result = await preloadMorningOutreachBatch();
  return Response.json({ ok: true, ...result });
}

export async function GET(request: Request) {
  return run(request);
}

export async function POST(request: Request) {
  return run(request);
}