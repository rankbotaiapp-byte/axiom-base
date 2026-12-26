import { NextResponse } from "next/server";
import { z } from "zod";
import { parsePulseKind } from "@/lib/axiom/owner-desk-pulse";
import { runStorefrontPulseRecord } from "@/lib/axiom/storefront-pulse-handler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const buckets = new Map<string, { count: number; reset: number }>();

function pulseAllowed(caller: string, now = Date.now()): boolean {
  const key = caller.trim().slice(0, 80) || "local";
  const windowMs = 10 * 60 * 1000;
  const row = buckets.get(key);
  if (!row || row.reset <= now) {
    buckets.set(key, { count: 1, reset: now + windowMs });
    return true;
  }
  if (row.count >= 60) return false;
  row.count += 1;
  return true;
}

const BodySchema = z.object({
  slug: z.string().min(1).max(80),
  kind: z.string().min(1).max(24),
  tileId: z.string().max(80).optional(),
  utmCampaign: z.string().max(80).optional(),
  postId: z.string().max(80).optional(),
  service: z.string().max(80).optional(),
});

export async function POST(request: Request): Promise<Response> {
  const caller = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (!pulseAllowed(`storefront-pulse:${caller}`)) {
    return NextResponse.json({ ok: false }, { status: 429 });
  }
  const raw = await request.json().catch(() => null);
  const parsed = BodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  const kind = parsePulseKind(parsed.data.kind);
  if (!kind) return NextResponse.json({ ok: false }, { status: 400 });
  const { recordStorefrontPulse } = await import("@/lib/axiom/owner-desk-pulse.server");
  const recorded = await runStorefrontPulseRecord(() =>
    recordStorefrontPulse({
      slug: parsed.data.slug,
      kind,
      tileId: parsed.data.tileId,
      utmCampaign: parsed.data.utmCampaign,
      postId: parsed.data.postId,
      service: parsed.data.service,
      isSimulated: false,
    }),
  );
  if (!recorded.ok) {
    console.error("[storefront/pulse]", {
      slug: parsed.data.slug,
      kind,
      postId: parsed.data.postId ?? "",
      tileId: parsed.data.tileId ?? "",
      error: recorded.detail,
    });
    return NextResponse.json({ ok: false, error: recorded.error }, { status: recorded.httpStatus });
  }
  return NextResponse.json({ ok: true });
}
