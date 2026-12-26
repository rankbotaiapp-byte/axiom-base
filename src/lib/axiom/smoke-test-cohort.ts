/** Active batch tag for the 5-shop plumbing/electrical smoke cohort. */
export const SMOKE_TEST_BATCH_PLUMBING_ELECTRICAL = "plumbing_electrical_5";

export type SmokeConvertedPlan = "none" | "150_monthly" | "1500_one_time";

export type SmokeCohortShopRow = {
  leadSlug: string;
  businessName: string;
  tradeType: string;
  smokeTestBatch: string;
  mediaQaPassed: boolean;
  outreachApproved: boolean;
  trialStartedAt: string | null;
  firstValueAt: string | null;
  convertedPlan: SmokeConvertedPlan;
  outreachStatus: string;
  shopSlug: string | null;
  storefrontPreviewOk: boolean;
  attributionOk: boolean;
  blockers: string[];
};

export type SmokeCohortFunnelMetrics = {
  linkToTrialRate: number | null;
  timeToFirstValueHoursMedian: number | null;
  trialToPaidRate: number | null;
  cohortSize: number;
  trialsStarted: number;
  firstValueCount: number;
  paidConversions: number;
  outreachLinksSent: number;
};

export type SmokeCohortSnapshot = {
  batchId: string;
  metrics: SmokeCohortFunnelMetrics;
  shops: SmokeCohortShopRow[];
};

export function isSmokeConvertedPlan(value: string): value is SmokeConvertedPlan {
  return value === "none" || value === "150_monthly" || value === "1500_one_time";
}

export type SmokeLeadGateRow = {
  leadSlug: string;
  smokeTestBatch: string;
  mediaQaPassed: boolean;
  outreachApproved: boolean;
  outreachStatus: string;
};

export type SmokeDispatchGateResult =
  | { ok: true; queueStatus: "pending" | "draft" }
  | { ok: false; reason: string; queueStatus: "draft" };

export function evaluateSmokeDispatchGate(input: {
  row: SmokeLeadGateRow;
  previewOk: boolean;
}): SmokeDispatchGateResult {
  if (!input.row.smokeTestBatch.trim()) {
    return { ok: true, queueStatus: "pending" };
  }
  const blockers: string[] = [];
  if (!input.row.mediaQaPassed) blockers.push("media_qa_passed");
  if (!input.row.outreachApproved) blockers.push("outreach_approved");
  if (!input.previewOk) blockers.push("storefront_preview");
  if (blockers.length) {
    return {
      ok: false,
      reason: `Smoke cohort blocked: ${blockers.join(", ")}`,
      queueStatus: "draft",
    };
  }
  return { ok: true, queueStatus: "pending" };
}