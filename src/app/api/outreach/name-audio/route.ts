import { NextResponse } from "next/server";
import { resolveOutreachNameAudio } from "@/lib/axiom/outreach-name-audio.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const leadId = url.searchParams.get("leadId")?.trim().slice(0, 80) ?? "";
  const businessName = url.searchParams.get("businessName")?.trim().slice(0, 120) ?? "";

  if (!leadId && !businessName) {
    return NextResponse.json({ ok: false, reason: "missing" }, { status: 400 });
  }

  const result = await resolveOutreachNameAudio({ leadId, businessName });

  if (!result.ok) {
    if (result.reason === "tts_unavailable") {
      return NextResponse.json({ ok: false, reason: result.reason });
    }
    return NextResponse.json(
      { ok: false, reason: result.reason },
      { status: result.reason === "missing" ? 400 : 404 },
    );
  }

  return NextResponse.json({
    ok: true,
    url: result.url,
    cached: result.cached,
    spokenName: result.spokenName,
  });
}