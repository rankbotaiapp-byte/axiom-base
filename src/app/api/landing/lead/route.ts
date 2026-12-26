import { NextResponse } from "next/server";
import { BusinessLookupError, readLandingLead } from "@/lib/axiom/business-lookup.server";
import { defaultPlumbingLandingLead, parseLandingLeadQuery } from "@/lib/axiom/landing-preview";
import { buildOutreachFollowUp, buildOutreachFollowUpSms } from "@/lib/axiom/conversion-copy";
import { resolvePublicAppOrigin } from "@/lib/axiom/public-app-url";
import { findCustomLeadHero } from "@/lib/axiom/custom-lead-heroes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Instant follow-up copy (ROI framing + direct /t/[slug] preview) for the lead that just landed. */
function instantFollowUp(
  requestOrigin: string,
  lead: { slug?: string; businessName?: string; trade?: string },
): { subject: string; text: string; sms: string; previewUrl: string } | null {
  const slug = String(lead.slug || "").trim();
  if (!slug) return null;
  const origin = resolvePublicAppOrigin(requestOrigin).replace(/\/$/, "");
  const previewUrl = `${origin}/t/${encodeURIComponent(slug)}`;
  const input = {
    businessName: lead.businessName || "",
    niche: lead.trade || "plumbing",
    demoUrl: previewUrl,
  };
  const email = buildOutreachFollowUp(input);
  return { subject: email.subject, text: email.text, sms: buildOutreachFollowUpSms(input), previewUrl };
}

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const { leadId, slug } = parseLandingLeadQuery({
      lead_id: url.searchParams.get("lead_id"),
      lead: url.searchParams.get("lead"),
      slug: url.searchParams.get("slug"),
      biz: url.searchParams.get("biz"),
      b: url.searchParams.get("b"),
    });
    if (!leadId && !slug) {
      /* ?b=&phone= preview links: only the hand-made hero comes back, never a dataset row. */
      const name = (url.searchParams.get("b") ?? "").slice(0, 80);
      const phone = (url.searchParams.get("phone") ?? "").slice(0, 40);
      const assigned = name || phone ? findCustomLeadHero({ businessName: name, phone }) : null;
      if (assigned) {
        const lead = {
          ...defaultPlumbingLandingLead(""),
          hero: { source: "custom" as const, stillUrl: assigned.stillUrl, videoUrl: "" },
        };
        return NextResponse.json({ ok: true, lead, followUp: null });
      }
      return NextResponse.json({ ok: false, error: "Pass lead_id or slug." }, { status: 400 });
    }
    let lead;
    try {
      lead = await readLandingLead(leadId ? { id: leadId } : { slug });
    } catch (err) {
      if (!slug || !(err instanceof BusinessLookupError) || err.status < 500) throw err;
      console.warn("[landing/lead] database lookup failed; using default plumbing preview", { slug });
      lead = null;
    }
    if (!lead) {
      if (!slug) return NextResponse.json({ ok: false, error: "Unknown lead." }, { status: 404 });
      lead = defaultPlumbingLandingLead(slug);
    } else {
      void import("@/lib/axiom/growth-engine.server").then((mod) =>
        mod.recordFunnelEvent({
          leadId: lead.id || leadId || slug,
          event: "clicked",
          trade: lead.trade || "plumbing",
          city: lead.city || "",
        }),
      ).catch(() => undefined);
    }
    return NextResponse.json({ ok: true, lead, followUp: instantFollowUp(url.origin, lead) });
  } catch (err) {
    const error = err instanceof Error ? err.message : "Lookup failed.";
    return NextResponse.json({ ok: false, error }, { status: 500 });
  }
}
