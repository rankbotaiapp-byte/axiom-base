import { NextResponse } from "next/server";
import { z } from "zod";
import { buildOperatorDeskPayload } from "@/lib/axiom/operator-data.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const QuerySchema = z.object({
  slug: z.string().min(1).max(80),
});

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const parsed = QuerySchema.safeParse({ slug: url.searchParams.get("slug") ?? "" });
  if (!parsed.success) {
    return NextResponse.json({ error: "slug required" }, { status: 400 });
  }
  const payload = await buildOperatorDeskPayload(parsed.data.slug);
  if (!payload) {
    return NextResponse.json({ error: "Shop not found" }, { status: 404 });
  }
  return NextResponse.json(payload);
}