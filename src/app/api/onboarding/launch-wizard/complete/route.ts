import { cleanShopSlug } from "@/lib/axiom/hydrate-storefront";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { slug?: string };
  const slug = cleanShopSlug(body.slug || "");
  if (!slug) return Response.json({ ok: false, error: "slug required" }, { status: 400 });
  try {
    const { completeLaunchWizard } = await import("@/lib/axiom/sprint2-dispatch.server");
    await completeLaunchWizard(slug);
    return Response.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "complete failed";
    return Response.json({ ok: false, error: message }, { status: 500 });
  }
}