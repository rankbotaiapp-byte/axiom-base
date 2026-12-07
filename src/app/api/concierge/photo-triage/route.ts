import { NextResponse } from "next/server";
import { z } from "zod";
import { companionAllowed } from "@/lib/axiom/companion-desk";
import { PHOTO_TRIAGE_MAX_BYTES } from "@/lib/axiom/photo-triage";
import { photoTriagePublicJson, runPhotoTriage } from "@/lib/axiom/photo-triage-run.server";

export const runtime = "nodejs";
export const maxDuration = 45;

const BodySchema = z.object({
  slug: z.string().min(1).max(80).optional(),
  niche: z.string().max(40).optional(),
  imageDataUrl: z.string().min(32).max(PHOTO_TRIAGE_MAX_BYTES),
  note: z.string().max(400).optional(),
});

function callerOf(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
}

export async function POST(request: Request): Promise<Response> {
  const { requireAutopilotSwitch } = await import("@/lib/axiom/autopilot-switches.server");
  const gate = await requireAutopilotSwitch("emergency_photo_triage");
  if (!gate.ok) {
    return NextResponse.json({ ok: false, error: "Emergency photo triage is disabled." }, { status: 403 });
  }

  const raw = await request.json().catch(() => null);
  const parsed = BodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Send a photo as imageDataUrl." }, { status: 400 });
  }
  const body = parsed.data;
  if (!companionAllowed(`photo-triage:${callerOf(request)}`)) {
    return NextResponse.json({ ok: false, error: "Photo triage is cooling down. Try again shortly." }, { status: 429 });
  }

  const slug = (body.slug || "demo").replace(/^\/+/, "").split("/")[0] || "demo";
  const result = await runPhotoTriage({
    slug,
    niche: body.niche,
    imageDataUrl: body.imageDataUrl,
    note: body.note,
  });
  return NextResponse.json(photoTriagePublicJson(result));
}