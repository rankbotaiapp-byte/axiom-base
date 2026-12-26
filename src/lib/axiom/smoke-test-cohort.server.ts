import "server-only";
import type { Sql } from "@/lib/db";
import {
  SMOKE_TEST_BATCH_PLUMBING_ELECTRICAL,
  evaluateSmokeDispatchGate,
  type SmokeCohortFunnelMetrics,
  type SmokeCohortShopRow,
  type SmokeCohortSnapshot,
  type SmokeConvertedPlan,
  type SmokeDispatchGateResult,
  type SmokeLeadGateRow,
  isSmokeConvertedPlan,
} from "./smoke-test-cohort";

export type { SmokeLeadGateRow, SmokeDispatchGateResult } from "./smoke-test-cohort";
export { evaluateSmokeDispatchGate } from "./smoke-test-cohort";

function missingColumn(err: unknown): boolean {
  const message = err instanceof Error ? err.message : "";
  return /undefined_column|does not exist/i.test(message);
}

export async function storefrontPreviewOk(origin: string, leadSlug: string): Promise<boolean> {
  const base = origin.replace(/\/$/, "");
  const slug = leadSlug.trim();
  if (!slug) return false;
  try {
    const res = await fetch(`${base}/t/${encodeURIComponent(slug)}`, {
      method: "GET",
      redirect: "follow",
      signal: AbortSignal.timeout(12_000),
      headers: { accept: "text/html" },
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function loadSmokeLeadGateRow(sql: Sql, leadSlug: string): Promise<SmokeLeadGateRow | null> {
  const key = leadSlug.trim();
  if (!key) return null;
  try {
    const rows = await sql<{
      lead_slug: string;
      smoke_test_batch: string | null;
      media_qa_passed: boolean | null;
      outreach_approved: boolean | null;
      outreach_status: string | null;
    }>`
      select lead_slug, smoke_test_batch, media_qa_passed, outreach_approved, outreach_status
      from preloaded_leads where lead_slug = ${key} limit 1
    `;
    const row = rows[0];
    if (!row) return null;
    return {
      leadSlug: row.lead_slug,
      smokeTestBatch: String(row.smoke_test_batch ?? "").trim(),
      mediaQaPassed: Boolean(row.media_qa_passed),
      outreachApproved: Boolean(row.outreach_approved),
      outreachStatus: String(row.outreach_status ?? "").trim(),
    };
  } catch (err) {
    if (missingColumn(err)) return null;
    throw err;
  }
}

export async function assertSmokeTestMayDispatch(
  sql: Sql,
  leadSlug: string,
  origin: string,
): Promise<SmokeDispatchGateResult> {
  const row = await loadSmokeLeadGateRow(sql, leadSlug);
  if (!row?.smokeTestBatch) return { ok: true, queueStatus: "pending" };
  const previewOk = await storefrontPreviewOk(origin, row.leadSlug);
  return evaluateSmokeDispatchGate({ row, previewOk });
}

function hoursBetween(startIso: string, endIso: string): number {
  const a = Date.parse(startIso);
  const b = Date.parse(endIso);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return 0;
  return (b - a) / (1000 * 60 * 60);
}

function median(nums: number[]): number | null {
  if (!nums.length) return null;
  const sorted = [...nums].sort((x, y) => x - y);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function computeMetrics(shops: SmokeCohortShopRow[]): SmokeCohortFunnelMetrics {
  const cohortSize = shops.length;
  const outreachLinksSent = shops.filter((s) => s.outreachApproved || s.outreachStatus === "queued" || s.outreachStatus === "sent").length;
  const trialsStarted = shops.filter((s) => s.trialStartedAt).length;
  const firstValueCount = shops.filter((s) => s.firstValueAt).length;
  const paidConversions = shops.filter(
    (s) => s.convertedPlan === "150_monthly" || s.convertedPlan === "1500_one_time",
  ).length;

  const linkToTrialRate =
    outreachLinksSent > 0 ? Math.round((trialsStarted / outreachLinksSent) * 1000) / 1000 : null;

  const ttfvHours = shops
    .filter((s) => s.trialStartedAt && s.firstValueAt)
    .map((s) => hoursBetween(s.trialStartedAt!, s.firstValueAt!));
  const timeToFirstValueHoursMedian = median(ttfvHours);

  const trialToPaidRate =
    trialsStarted > 0 ? Math.round((paidConversions / trialsStarted) * 1000) / 1000 : null;

  return {
    cohortSize,
    outreachLinksSent,
    trialsStarted,
    firstValueCount,
    paidConversions,
    linkToTrialRate,
    timeToFirstValueHoursMedian,
    trialToPaidRate,
  };
}

export async function readSmokeCohortSnapshot(
  sql: Sql,
  origin: string,
  batchId: string = SMOKE_TEST_BATCH_PLUMBING_ELECTRICAL,
): Promise<SmokeCohortSnapshot | null> {
  try {
    const rows = await sql<{
      lead_slug: string;
      business_name: string;
      trade_type: string | null;
      smoke_test_batch: string | null;
      media_qa_passed: boolean | null;
      outreach_approved: boolean | null;
      trial_started_at: string | null;
      first_value_at: string | null;
      converted_plan: string | null;
      outreach_status: string | null;
    }>`
      select lead_slug, business_name, trade_type, smoke_test_batch, media_qa_passed, outreach_approved,
             trial_started_at::text, first_value_at::text, converted_plan, outreach_status
      from preloaded_leads
      where smoke_test_batch = ${batchId}
      order by business_name asc
      limit 12
    `;
    if (!rows.length) return null;

    const shops: SmokeCohortShopRow[] = [];
    for (const row of rows) {
      const leadSlug = row.lead_slug;
      const shopRows = await sql<{ slug: string }>`
        select slug from shops where slug = ${leadSlug} limit 1
      `.catch(() => [] as { slug: string }[]);
      const shopSlug = shopRows[0]?.slug ?? null;

      let attributionOk = true;
      if (shopSlug) {
        const appt = await sql<{ n: number }>`
          select count(*)::int as n from appointments
          where shop_id = (select id from shops where slug = ${shopSlug} limit 1)
            and coalesce(is_simulated, false) = false
            and created_at >= now() - interval '90 days'
            and attribution_json is not null
            and attribution_json::text not in ('null', '{}')
          limit 1
        `.catch(() => [{ n: 0 }]);
        attributionOk = (appt[0]?.n ?? 0) > 0 || Boolean(row.first_value_at);
      } else if (row.trial_started_at) {
        attributionOk = false;
      }

      const previewOk = await storefrontPreviewOk(origin, leadSlug);
      const converted: SmokeConvertedPlan = isSmokeConvertedPlan(String(row.converted_plan ?? ""))
        ? (row.converted_plan as SmokeConvertedPlan)
        : "none";

      const blockers: string[] = [];
      if (!row.media_qa_passed) blockers.push("Media QA not passed");
      if (!row.outreach_approved) blockers.push("Outreach not approved");
      if (!previewOk) blockers.push("Storefront preview check failed");
      if (!attributionOk) blockers.push("Missing shop link or attribution on first value");
      if (!shopSlug && row.trial_started_at) blockers.push("Trial started but no tenant shop slug");

      shops.push({
        leadSlug,
        businessName: row.business_name,
        tradeType: String(row.trade_type ?? "").trim(),
        smokeTestBatch: String(row.smoke_test_batch ?? "").trim(),
        mediaQaPassed: Boolean(row.media_qa_passed),
        outreachApproved: Boolean(row.outreach_approved),
        trialStartedAt: row.trial_started_at,
        firstValueAt: row.first_value_at,
        convertedPlan: converted,
        outreachStatus: String(row.outreach_status ?? "").trim(),
        shopSlug,
        storefrontPreviewOk: previewOk,
        attributionOk,
        blockers,
      });
    }

    return {
      batchId,
      metrics: computeMetrics(shops),
      shops,
    };
  } catch (err) {
    if (missingColumn(err)) return null;
    throw err;
  }
}

export async function promoteSmokeDraftQueue(sql: Sql, leadSlug: string): Promise<void> {
  await sql`
    update outreach_queue
    set status = 'pending', detail = coalesce(nullif(detail, ''), 'Smoke cohort approved')
    where lead_slug = ${leadSlug} and status = 'draft'
  `.catch(() => undefined);
}