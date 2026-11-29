import { NextResponse } from "next/server";
import { z } from "zod";
import { applyApprovalAction, loadApprovalPack } from "@/lib/axiom/demand-radar.server";
import { cleanShopSlug } from "@/lib/axiom/hydrate-storefront";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BodySchema = z.object({
  slug: z.string().min(1).max(80),
  token: z.string().min(8).max(120),
  action: z.enum(["approve_all", "approve", "swap", "caption"]),
  postId: z.string().max(80).optional(),
  caption: z.string().max(420).optional(),
});

export async function GET(request: Request) {
  const url = new URL(request.url);
  const slug = cleanShopSlug(url.searchParams.get("slug") || "");
  const token = (url.searchParams.get("token") || "").trim();
  const pack = await loadApprovalPack(slug, token);
  if (!pack) return NextResponse.json({ ok: false, error: "Link expired." }, { status: 404 });
  return NextResponse.json({ ok: true, pack });
}

export async function POST(request: Request) {
  const raw = await request.json().catch(() => null);
  const parsed = BodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Missing approval fields." }, { status: 400 });
  }
  const slug = cleanShopSlug(parsed.data.slug);
  const result = await applyApprovalAction({
    slug,
    token: parsed.data.token,
    action: parsed.data.action,
    postId: parsed.data.postId,
    caption: parsed.data.caption,
  });
  if ("error" in result && "status" in result && !("posts" in result)) {
    const ok = result.status === 200;
    return NextResponse.json({ ok, error: result.error }, { status: result.status });
  }
  return NextResponse.json({ ok: true, pack: result });
}
