import { NextResponse } from "next/server";
import { z } from "zod";
import { cleanShopSlug } from "@/lib/axiom/hydrate-storefront";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BodySchema = z.object({
  phone: z.string().min(7).max(28),
  niche: z.string().max(40).optional(),
});

type RouteContext = { params: Promise<{ slug: string }> };

export async function POST(request: Request, context: RouteContext) {
  const { slug: rawSlug } = await context.params;
  const slug = cleanShopSlug(rawSlug);
  if (!slug) {
    return NextResponse.json({ ok: false, error: "Unknown storefront." }, { status: 404 });
  }
  const json = await request.json().catch(() => null);
  const parsed = BodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Enter a mobile number." }, { status: 400 });
  }
  const { startOwnerTestDrive } = await import("@/lib/axiom/test-drive.server");
  const result = await startOwnerTestDrive({
    slug,
    phone: parsed.data.phone,
    niche: parsed.data.niche,
  });
  if (!result.ok) {
    const status = result.code === "rate_limit_phone" || result.code === "rate_limit_slug" ? 429 : 400;
    return NextResponse.json({ ok: false, error: result.error, code: result.code }, { status });
  }
  return NextResponse.json({
    ok: true,
    sessionId: result.sessionId,
    simulated: result.simulated,
    message_kind: "owner_test_drive",
    delivery: result.delivery,
  });
}