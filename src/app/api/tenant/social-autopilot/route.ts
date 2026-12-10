import { NextResponse } from "next/server";
import { z } from "zod";
import { tenantSocialFunded } from "@/lib/zernio-guards";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const QuerySchema = z.object({
  slug: z.string().min(3).max(80),
});

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const parsed = QuerySchema.safeParse({ slug: url.searchParams.get("slug") });
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "slug required" }, { status: 400 });
  }
  const { fetchTenantSocialGate } = await import("@/lib/axiom/tenant-social-billing.server");
  const tenant = await fetchTenantSocialGate(parsed.data.slug);
  if (!tenant) {
    return NextResponse.json({
      ok: true,
      locked: true,
      status: "trial_locked" as const,
      message: "Social Autopilot unlocks automatically when your $150/mo plan activates after the $1 trial.",
    });
  }
  const funded = tenantSocialFunded(tenant);
  return NextResponse.json({
    ok: true,
    locked: !funded,
    status: tenant.socialBillingStatus,
    enabled: tenant.socialAutopilotEnabled,
    profiles: tenant.zernioProfileIds.length,
    maxProfiles: tenant.socialMaxProfiles,
    postsUsed: tenant.socialPostsUsedThisCycle,
    postQuota: tenant.socialMonthlyPostQuota,
    message: funded
      ? "Social Autopilot is funded — connect your Google, Instagram, and Facebook accounts from this desk."
      : tenant.socialBillingStatus === "past_due"
        ? "Publishing paused — update billing to resume Social Autopilot."
        : "Social Autopilot is locked during your $1 trial. It unlocks automatically when your $150/mo plan payment settles.",
  });
}