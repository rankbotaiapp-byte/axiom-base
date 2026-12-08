import { NextResponse } from "next/server";
import { z } from "zod";
import { assignCustomDomain } from "@/lib/axiom/custom-domain.server";
import { publicJsonError } from "@/lib/axiom/public-api-error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({
  shopSlug: z.string().min(3).max(80),
  domain: z.string().min(3).max(253),
  mode: z.enum(["booking_subdomain", "main_website"]),
});

export async function POST(request: Request): Promise<Response> {
  try {
    const body = Body.parse(await request.json());
    const result = await assignCustomDomain(request, body.shopSlug, body.domain, body.mode);
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return publicJsonError(err, "Could not start domain connection");
  }
}