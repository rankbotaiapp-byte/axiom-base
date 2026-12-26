import { assertMasterDesk } from "@/lib/axiom/business-lookup.server";
import { publicJsonError } from "@/lib/axiom/public-api-error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    await assertMasterDesk(request);
    const url = new URL(request.url);
    const realOnly = url.searchParams.get("realOnly") !== "0";
    const { readFounderCockpitSnapshot, readFounderHealthLights, readTreasuryHealthSafe } = await import(
      "@/lib/axiom/founder-cockpit.server"
    );
    const [snapshot, lights, treasury] = await Promise.all([
      readFounderCockpitSnapshot(request, { realShopsOnly: realOnly }),
      readFounderHealthLights(request),
      readTreasuryHealthSafe(),
    ]);
    return Response.json(
      { ok: true, ...snapshot, lights, treasuryCheckedAt: treasury.checkedAt },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (err) {
    const status =
      err && typeof err === "object" && "status" in err && typeof (err as { status: number }).status === "number"
        ? (err as { status: number }).status
        : 500;
    if (status === 401 || status === 403) {
      return publicJsonError(err, "Unauthorized");
    }
    return publicJsonError(err, "Could not load founder cockpit");
  }
}

export async function POST(request: Request) {
  try {
    await assertMasterDesk(request);
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const action = typeof body.action === "string" ? body.action : "";

    if (action === "mark_pulse_fixed") {
      const incidentId = typeof body.incidentId === "string" ? body.incidentId : "";
      if (!incidentId) return Response.json({ ok: false, error: "incidentId required" }, { status: 400 });
      const { getSql } = await import("@/lib/db");
      const sql = await getSql();
      await sql`
        update watchdog_incidents set status = 'auto_resolved', updated_at = now()
        where id = ${incidentId}
      `.catch(() => undefined);
      return Response.json({ ok: true });
    }

    if (action === "pause_shop_site") {
      const shopSlug = typeof body.shopSlug === "string" ? body.shopSlug.trim() : "";
      if (!shopSlug) return Response.json({ ok: false, error: "shopSlug required" }, { status: 400 });
      const { getSql } = await import("@/lib/db");
      const sql = await getSql();
      await sql`
        update shops set social_autopilot_enabled = false, updated_at = now()
        where slug = ${shopSlug}
      `.catch(() => undefined);
      return Response.json({ ok: true });
    }

    if (action === "retry_billing") {
      const shopSlug = typeof body.shopSlug === "string" ? body.shopSlug.trim() : "";
      if (!shopSlug) return Response.json({ ok: false, error: "shopSlug required" }, { status: 400 });
      const { getSql } = await import("@/lib/db");
      const sql = await getSql();
      await sql`
        update shop_billing
        set first_lead_activation_reason = '', updated_at = now()
        where shop_id = (select id from shops where slug = ${shopSlug} limit 1)
      `.catch(() => undefined);
      return Response.json({ ok: true, note: "Billing flag cleared — Stripe will retry on the next cycle." });
    }

    if (action === "resend_unlock_sms") {
      const shopSlug = typeof body.shopSlug === "string" ? body.shopSlug.trim() : "";
      if (!shopSlug) return Response.json({ ok: false, error: "shopSlug required" }, { status: 400 });
      const { sendUnlockWelcomeSms } = await import("@/lib/axiom/sprint2-dispatch.server");
      const result = await sendUnlockWelcomeSms({ slug: shopSlug });
      return Response.json({ ok: result.sent, note: result.reason });
    }

    if (action === "smoke_media_qa") {
      const leadSlug = typeof body.leadSlug === "string" ? body.leadSlug.trim() : "";
      const passed = body.passed === true;
      if (!leadSlug) return Response.json({ ok: false, error: "leadSlug required" }, { status: 400 });
      const { getSql } = await import("@/lib/db");
      const sql = await getSql();
      await sql`
        update preloaded_leads set media_qa_passed = ${passed}, updated_at = now()
        where lead_slug = ${leadSlug} and smoke_test_batch <> ''
      `.catch(() => undefined);
      return Response.json({ ok: true });
    }

    if (action === "smoke_outreach_approved") {
      const leadSlug = typeof body.leadSlug === "string" ? body.leadSlug.trim() : "";
      const approved = body.approved === true;
      if (!leadSlug) return Response.json({ ok: false, error: "leadSlug required" }, { status: 400 });
      const { getSql } = await import("@/lib/db");
      const { promoteSmokeDraftQueue, assertSmokeTestMayDispatch } = await import("@/lib/axiom/smoke-test-cohort.server");
      const { resolvePublicAppOrigin } = await import("@/lib/axiom/public-app-url");
      const sql = await getSql();
      const origin = resolvePublicAppOrigin(new URL(request.url).origin);
      await sql`
        update preloaded_leads set outreach_approved = ${approved}, updated_at = now()
        where lead_slug = ${leadSlug} and smoke_test_batch <> ''
      `.catch(() => undefined);
      if (approved) {
        const gate = await assertSmokeTestMayDispatch(sql, leadSlug, origin);
        if (gate.ok) {
          await promoteSmokeDraftQueue(sql, leadSlug);
          await sql`
            update preloaded_leads set outreach_status = 'ready_to_fire'
            where lead_slug = ${leadSlug} and smoke_test_batch <> ''
          `.catch(() => undefined);
        }
      }
      return Response.json({ ok: true });
    }

    if (action === "revenue_media_qa") {
      const postId = typeof body.postId === "string" ? body.postId.trim() : "";
      const passed = body.passed === true;
      if (!postId) return Response.json({ ok: false, error: "postId required" }, { status: 400 });
      const { getSql } = await import("@/lib/db");
      const sql = await getSql();
      await sql`
        update shop_social_posts set media_qa_passed = ${passed}
        where id = ${postId}
      `.catch(() => undefined);
      return Response.json({ ok: true });
    }

    if (action === "revenue_owner_approve") {
      const postId = typeof body.postId === "string" ? body.postId.trim() : "";
      if (!postId) return Response.json({ ok: false, error: "postId required" }, { status: 400 });
      const { getSql } = await import("@/lib/db");
      const sql = await getSql();
      await sql`
        update shop_social_posts
        set approval_state = 'approved'
        where id = ${postId} and media_qa_passed = true
      `.catch(() => undefined);
      return Response.json({ ok: true });
    }

    if (action === "pause_shop_autopilot") {
      const shopSlug = typeof body.shopSlug === "string" ? body.shopSlug.trim() : "";
      if (!shopSlug) return Response.json({ ok: false, error: "shopSlug required" }, { status: 400 });
      const { getSql } = await import("@/lib/db");
      const sql = await getSql();
      await sql`
        update shops set social_autopilot_enabled = false, updated_at = now()
        where slug = ${shopSlug}
      `.catch(() => undefined);
      return Response.json({ ok: true });
    }

    return Response.json({ ok: false, error: "Unknown action" }, { status: 400 });
  } catch (err) {
    return publicJsonError(err, "Action failed");
  }
}