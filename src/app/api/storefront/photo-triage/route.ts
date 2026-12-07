import { NextResponse } from "next/server";
import { z } from "zod";
import { companionAllowed } from "@/lib/axiom/companion-desk";
import { PHOTO_TRIAGE_MAX_BYTES } from "@/lib/axiom/photo-triage";
import { photoTriagePublicJson, runPhotoTriage } from "@/lib/axiom/photo-triage-run.server";

export const runtime = "nodejs";
export const maxDuration = 45;

const BodySchema = z.object({
  slug: z.string().min(1).max(80),
  niche: z.string().max(40).optional(),
  imageDataUrl: z.string().min(32).max(PHOTO_TRIAGE_MAX_BYTES),
  note: z.string().max(400).optional(),
});

function callerOf(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
}

export async function POST(request: Request): Promise<Response> {
  const raw = await request.json().catch(() => null);
  const parsed = BodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Send a photo as imageDataUrl." }, { status: 400 });
  }
  if (!companionAllowed(`storefront-photo-triage:${callerOf(request)}`)) {
    return NextResponse.json({ ok: false, error: "Photo triage is cooling down. Try again shortly." }, { status: 429 });
  }
  const body = parsed.data;
  const result = await runPhotoTriage({
    slug: body.slug,
    niche: body.niche,
    imageDataUrl: body.imageDataUrl,
    note: body.note,
  });
  return NextResponse.json(photoTriagePublicJson(result));
}