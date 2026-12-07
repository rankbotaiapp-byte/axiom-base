import { NextResponse } from "next/server";
import { z } from "zod";
import { publicJsonError } from "@/lib/axiom/public-api-error";
import { SOCIAL_PUBLISH_TARGETS } from "@/lib/axiom/autopilot-publish";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ChannelToggleSchema = z.object({
  ownerGranted: z.boolean(),
  autopilotEnabled: z.boolean(),
});

const PostSchema = z.object({
  action: z.enum(["stage", "approve", "skip", "channels"]),
  ledgerSlug: z.string().max(80).optional(),
  niche: z.string().max(40).optional(),
  sheetId: z.string().max(40).optional(),
  tileId: z.string().max(80).optional(),
  slotCount: z.number().int().min(1).max(7).optional(),
  funnelMode: z.enum(["homeowner_booking", "b2b_contractor", "b2b"]).optional(),
  channelTargets: z.array(z.string().max(40)).max(4).optional(),
  approvalToken: z.string().max(120).optional(),
  approveSlug: z.string().max(80).optional(),
  postIds: z.array(z.string().max(80)).max(12).optional(),
  toggles: z
    .object({
      web_storefront: ChannelToggleSchema,
      facebook: ChannelToggleSchema,
      instagram: ChannelToggleSchema,
      google_business: ChannelToggleSchema,
    })
    .partial()
    .optional(),
});

export async function GET(request: Request): Promise<Response> {
  try {
    const { assertAutopilotDesk } = await import("@/lib/axiom/autopilot.server");
    await assertAutopilotDesk(request);
    const url = new URL(request.url);
    const ledgerSlug = url.searchParams.get("ledgerSlug") || undefined;
    const { readAxiomBrandProfile } = await import("@/lib/axiom/axiom-brand-autopilot.server");
    const { readCollageStudioDesk } = await import("@/lib/axiom/collage-studio.server");
    const [brand, desk] = await Promise.all([
      readAxiomBrandProfile(request, ledgerSlug),
      readCollageStudioDesk(request),
    ]);
    const brandPending = desk.pending.filter((row) => row.shopSlug === brand.ledgerSlug);
    return NextResponse.json({
      brand,
      sheets: desk.sheets,
      pending: brandPending,
    });
  } catch (err) {
    return publicJsonError(err, "Axiom brand desk unavailable");
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const { assertAutopilotDesk } = await import("@/lib/axiom/autopilot.server");
    await assertAutopilotDesk(request);
    const raw = await request.json().catch(() => null);
    const parsed = PostSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "Invalid brand Autopilot action." }, { status: 400 });
    }
    const body = parsed.data;

    if (body.action === "channels") {
      const ledgerSlug = (body.ledgerSlug || body.approveSlug || "").trim();
      if (!ledgerSlug || !body.toggles) {
        return NextResponse.json({ ok: false, error: "ledgerSlug and toggles required." }, { status: 400 });
      }
      const { updateAxiomBrandChannelToggles } = await import("@/lib/axiom/axiom-brand-autopilot.server");
      const map: Partial<
        Record<
          (typeof SOCIAL_PUBLISH_TARGETS)[number],
          { ownerGranted: boolean; autopilotEnabled: boolean }
        >
      > = {};
      for (const target of SOCIAL_PUBLISH_TARGETS) {
        const row = body.toggles[target];
        if (row) map[target] = { ownerGranted: row.ownerGranted, autopilotEnabled: row.autopilotEnabled };
      }
      const result = await updateAxiomBrandChannelToggles({ ledgerSlug, toggles: map });
      if (!result.ok) {
        return NextResponse.json({ ok: false, error: result.error }, { status: 422 });
      }
      return NextResponse.json({ ok: true });
    }

    if (body.action === "approve") {
      const slug = (body.approveSlug || body.ledgerSlug || "").trim();
      if (!slug) {
        return NextResponse.json({ ok: false, error: "approveSlug required." }, { status: 400 });
      }
      const { approveCollagePosts } = await import("@/lib/axiom/collage-studio.server");
      const result = await approveCollagePosts({
        shopSlug: slug,
        token: body.approvalToken,
        postIds: body.postIds,
      });
      return NextResponse.json({ ok: true, ...result });
    }

    if (body.action === "skip") {
      const slug = (body.approveSlug || body.ledgerSlug || "").trim();
      if (!slug) {
        return NextResponse.json({ ok: false, error: "approveSlug required." }, { status: 400 });
      }
      const { skipAxiomBrandPosts } = await import("@/lib/axiom/axiom-brand-autopilot.server");
      const result = await skipAxiomBrandPosts({
        shopSlug: slug,
        token: body.approvalToken,
        postIds: body.postIds,
      });
      return NextResponse.json({ ok: true, ...result });
    }

    const ledgerSlug = (body.ledgerSlug || "").trim();
    if (!ledgerSlug) {
      return NextResponse.json({ ok: false, error: "ledgerSlug required." }, { status: 400 });
    }
    const { requireAutopilotSwitch } = await import("@/lib/axiom/autopilot-switches.server");
    const brandGate = await requireAutopilotSwitch("axiom_brand_autopilot");
    if (!brandGate.ok) {
      return NextResponse.json(
        { ok: false, error: "Axiom brand Autopilot is off on the master switchboard." },
        { status: 403 },
      );
    }
    const cropGate = await requireAutopilotSwitch("collage_auto_crop");
    if (!cropGate.ok) {
      return NextResponse.json(
        { ok: false, error: "Collage tile picker is off on the master switchboard." },
        { status: 403 },
      );
    }
    const { stageAxiomBrandCollagePack, parseAxiomBrandFunnelMode } =
      await import("@/lib/axiom/axiom-brand-autopilot.server");
    const result = await stageAxiomBrandCollagePack({
      request,
      ledgerSlug,
      niche: body.niche,
      sheetId: body.sheetId,
      tileId: body.tileId,
      slotCount: body.slotCount,
      funnelMode: parseAxiomBrandFunnelMode(body.funnelMode),
      channelTargets: body.channelTargets as
        | import("@/lib/axiom/autopilot-publish").SocialPublishTarget[]
        | undefined,
    });
    if (result.error) {
      return NextResponse.json({ ok: false, error: result.error, ...result }, { status: 422 });
    }
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return publicJsonError(err, "Axiom brand action failed");
  }
}