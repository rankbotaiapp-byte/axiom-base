import { NextResponse } from "next/server";
import { z } from "zod";
import { checkTenantSlugAvailability, updateTenantSlug } from "@/lib/axiom/custom-domain.server";
import { publicJsonError } from "@/lib/axiom/public-api-error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PostBody = z.object({
  shopSlug: z.string().min(3).max(80),
  slug: z.string().min(1).max(80),
});

export async function POST(request: Request): Promise<Response> {
  try {
    const body = PostBody.parse(await request.json());
    const result = await updateTenantSlug(request, body.shopSlug, body.slug);
    return NextResponse.json({
      ok: true,
      slug: result.slug,
      message: "Share link updated. Old links redirect automatically for 301 SEO.",
    });
  } catch (err) {
    return publicJsonError(err, "Could not update link wording");
  }
}