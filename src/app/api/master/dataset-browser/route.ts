import { NextResponse } from "next/server";
import { AutopilotError } from "@/lib/axiom/autopilot.server";
import {
  assignLeadHeroFromUrls,
  backfillLeadHeroRouting,
  browsePreloadedLeads,
  heroRoutingStats,
  heroRoutingStatsByNiche,
  resetLeadHeroToDefault,
  updateLeadHeroOverlay,
  uploadAxiomCustomHero,
} from "@/lib/axiom/lead-hero-routing.server";
import { MASTER_HERO_MEDIA_PICKS } from "@/lib/axiom/master-hero-media-picks";
import type { HeroStatus } from "@/lib/axiom/lead-hero-routing";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function httpStatus(err: unknown): number {
  return err instanceof AutopilotError ? err.status : 500;
}

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    if (url.searchParams.get("stats") === "1") {
      const [stats, byNiche] = await Promise.all([
        heroRoutingStats(request),
        heroRoutingStatsByNiche(request),
      ]);
      return NextResponse.json({ ok: true, stats, byNiche });
    }
    if (url.searchParams.get("mediaPicks") === "1") {
      return NextResponse.json({ ok: true, picks: MASTER_HERO_MEDIA_PICKS });
    }
    const heroParam = url.searchParams.get("heroStatus") ?? "";
    const heroStatus = ["auto_default_ready", "needs_axiom_recreation", "custom_axiom_uploaded"].includes(heroParam)
      ? (heroParam as HeroStatus)
      : "";
    const result = await browsePreloadedLeads(request, {
      niche: url.searchParams.get("niche") ?? "",
      state: url.searchParams.get("state") ?? "",
      city: url.searchParams.get("city") ?? "",
      county: url.searchParams.get("county") ?? "",
      areaCode: url.searchParams.get("areaCode") ?? "",
      q: url.searchParams.get("q") ?? "",
      heroStatus,
      tab: (() => {
        const t = url.searchParams.get("tab") ?? "all";
        if (t === "makeover" || t === "stock" || t === "upgraded") return t;
        return "all";
      })(),
      imageTab: (() => {
        const t = url.searchParams.get("imageTab") ?? "";
        return t === "has_image" || t === "no_image" ? t : "";
      })(),
      cursor: url.searchParams.get("cursor") ?? "",
      limit: Math.min(50, Math.max(1, Number(url.searchParams.get("limit") || 50))),
      heroTier: (() => {
        const t = url.searchParams.get("heroTier") ?? "";
        return t === "default" || t === "custom" ? t : "";
      })(),
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    const error = err instanceof Error ? err.message : "Dataset browse failed.";
    return NextResponse.json({ ok: false, error }, { status: httpStatus(err) });
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      action?: string;
      limit?: number;
      niche?: string;
      onlyUnrouted?: boolean;
      leadId?: string;
      dataUrl?: string;
      fileName?: string;
      enabled?: boolean;
      imageUrl?: string;
      mp4Url?: string;
    };
    if (body.action === "backfill") {
      const result = await backfillLeadHeroRouting(request, {
        limit: body.limit,
        niche: body.niche,
        onlyUnrouted: body.onlyUnrouted,
      });
      return NextResponse.json({ ok: true, ...result });
    }
    if (body.action === "upload-hero") {
      const row = await uploadAxiomCustomHero(request, {
        leadId: String(body.leadId ?? ""),
        dataUrl: String(body.dataUrl ?? ""),
        fileName: body.fileName,
      });
      return NextResponse.json({ ok: true, row });
    }
    if (body.action === "reset-hero") {
      const row = await resetLeadHeroToDefault(request, { leadId: String(body.leadId ?? "") });
      return NextResponse.json({ ok: true, row });
    }
    if (body.action === "hero-overlay") {
      const row = await updateLeadHeroOverlay(request, {
        leadId: String(body.leadId ?? ""),
        enabled: body.enabled !== false,
      });
      return NextResponse.json({ ok: true, row });
    }
    if (body.action === "assign-hero") {
      const row = await assignLeadHeroFromUrls(request, {
        leadId: String(body.leadId ?? ""),
        imageUrl: String(body.imageUrl ?? ""),
        mp4Url: String(body.mp4Url ?? ""),
      });
      return NextResponse.json({ ok: true, row });
    }
    return NextResponse.json({ ok: false, error: "Unknown action." }, { status: 400 });
  } catch (err) {
    const error = err instanceof Error ? err.message : "Dataset action failed.";
    return NextResponse.json({ ok: false, error }, { status: httpStatus(err) });
  }
}