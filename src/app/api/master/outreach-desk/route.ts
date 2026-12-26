import { PRIMARY_NICHE } from "@/config/niche-sheets";
import { NextResponse } from "next/server";
import { AutopilotError } from "@/lib/axiom/autopilot.server";
import { createDeskTiming } from "@/lib/axiom/outreach-desk-timing";
import { parseCarouselDeskQueryNiche } from "@/lib/axiom/carousel-niche-desk";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function httpStatus(err: unknown): number {
  return err instanceof AutopilotError ? err.status : 500;
}

function deskJson(body: unknown, timing: ReturnType<typeof createDeskTiming>, status = 200): NextResponse {
  const { steps, totalMs } = timing.finish();
  if (process.env.NODE_ENV !== "production") {
    console.info("[outreach-desk]", { totalMs, steps });
  }
  return NextResponse.json(body, {
    status,
    headers: {
      "Server-Timing": timing.serverTimingHeader(),
      "Cache-Control": "no-store",
    },
  });
}

export async function GET(request: Request) {
  const timing = createDeskTiming();
  try {
    const url = new URL(request.url);
    const view = url.searchParams.get("view") || "batches";
    if (view === "carousel-counts") {
      const { countCarouselNicheInventory } = await import("@/lib/axiom/carousel-desk-handlers.server");
      timing.mark("import");
      const payload = await countCarouselNicheInventory(request);
      timing.mark("carousel-counts");
      return deskJson(payload, timing);
    }
    if (view === "command") {
      const { listCarouselDeskLeads, listCommandLeads } = await import("@/lib/axiom/lead-verification.server");
      timing.mark("import");
      const filter = (url.searchParams.get("filter") || "all") as
        | "all"
        | "prime"
        | "prime_candidates"
        | "needs_hero"
        | "needs_phone";
      const carousel = parseCarouselDeskQueryNiche(url.searchParams.get("carousel"));
      if (carousel) {
        const page = await listCarouselDeskLeads(request, {
          carousel,
          filter,
          search: url.searchParams.get("q") || "",
          limit: Number(url.searchParams.get("limit") || 50),
          cursor: url.searchParams.get("cursor"),
        });
        timing.mark("command-carousel");
        return deskJson({ leads: page.leads, nextCursor: page.nextCursor, carousel }, timing);
      }
      const niche = (url.searchParams.get("niche") || PRIMARY_NICHE) as "plumbing" | "electrical" | "hvac" | "all";
      const leads = await listCommandLeads(request, {
        filter,
        niche,
        search: url.searchParams.get("q") || "",
        limit: Number(url.searchParams.get("limit") || 40),
      });
      timing.mark("command-legacy");
      return deskJson({ leads }, timing);
    }
    if (view === "lead") {
      const { inspectDatasetLead } = await import("@/lib/axiom/outreach-desk.server");
      timing.mark("import");
      const page = await inspectDatasetLead(request, {
        batchId: url.searchParams.get("batchId") || undefined,
        leadId: url.searchParams.get("leadId") || undefined,
        index: Number(url.searchParams.get("index") || 0),
        hasPhone: url.searchParams.get("hasPhone") === "1",
        hasDatasetImages: url.searchParams.get("hasDatasetImages") === "1",
        unverified: url.searchParams.get("unverified") === "1",
      });
      timing.mark("lead");
      return deskJson(page, timing);
    }
    const { listDatasetBatches } = await import("@/lib/axiom/outreach-desk.server");
    timing.mark("import");
    const batches = await listDatasetBatches(request);
    timing.mark("batches");
    return deskJson({ batches }, timing);
  } catch (err) {
    const error = err instanceof Error ? err.message : "Desk inspector failed.";
    const code = err instanceof AutopilotError ? err.code : undefined;
    return NextResponse.json({ error, ...(code ? { code } : {}) }, { status: httpStatus(err) });
  }
}

export async function POST(request: Request) {
  try {
    const { attachLeadDatasetImage, recreateAnimatedHero, saveLeadPhone } = await import(
      "@/lib/axiom/outreach-desk.server"
    );
    const {
      pullPrimeConversionBatch,
      saveLeadIdentity,
      setLeadQa,
    } = await import("@/lib/axiom/lead-verification.server");
    const body = (await request.json()) as {
      action?: string;
      leadId?: string;
      phone?: string;
      imageUrl?: string;
      businessName?: string;
      city?: string;
      qaApproved?: boolean;
      notes?: string;
      niche?: "plumbing" | "electrical" | "hvac" | "all";
      limit?: number;
      leadIds?: string[];
      compileHero?: boolean;
      assignFallback?: boolean;
      queueOutreach?: boolean;
    };
    if (body.action === "prime-batch") {
      const result = await pullPrimeConversionBatch(request, {
        niche: body.niche,
        limit: body.limit,
        leadIds: body.leadIds,
        compileHero: body.compileHero,
        assignFallback: body.assignFallback,
        queueOutreach: body.queueOutreach,
      });
      return NextResponse.json(result);
    }
    const leadId = String(body.leadId ?? "").trim();
    if (!leadId) return NextResponse.json({ error: "Missing lead." }, { status: 400 });
    if (body.action === "save-identity") {
      const lead = await saveLeadIdentity(request, {
        leadId,
        businessName: body.businessName,
        city: body.city,
        phone: body.phone,
      });
      return NextResponse.json({ lead });
    }
    if (body.action === "save-qa") {
      const lead = await setLeadQa(request, {
        leadId,
        qaApproved: body.qaApproved === true,
        notes: body.notes,
      });
      return NextResponse.json({ lead });
    }
    if (body.action === "save-phone") {
      const lead = await saveLeadPhone(request, leadId, String(body.phone ?? ""));
      return NextResponse.json({ lead });
    }
    if (body.action === "upload-image") {
      const lead = await attachLeadDatasetImage(request, leadId, String(body.imageUrl ?? ""));
      return NextResponse.json({ lead });
    }
    if (body.action === "recreate-hero") {
      const lead = await recreateAnimatedHero(request, { leadId, imageUrl: body.imageUrl });
      return NextResponse.json({ lead });
    }
    return NextResponse.json({ error: "Unknown inspector action." }, { status: 400 });
  } catch (err) {
    const error = err instanceof Error ? err.message : "Desk inspector failed.";
    const code = err instanceof AutopilotError ? err.code : undefined;
    return NextResponse.json({ error, ...(code ? { code } : {}) }, { status: httpStatus(err) });
  }
}
