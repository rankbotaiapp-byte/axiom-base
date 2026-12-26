export type FounderInboxCard = {
  id: string;
  kind: "vendor" | "billing" | "approval" | "pulse";
  title: string;
  body: string;
  primaryLabel: string;
  secondaryLabel?: string;
  externalHref?: string;
  postId?: string;
  shopId?: string;
  shopSlug?: string;
  incidentId?: string;
  vendorId?: string;
};

export type FounderMoneyMetrics = {
  trialsActive: number;
  payingMonthly: number;
  jobsBooked30Days: number;
  estimatedClientCashCents: number;
};

export type { SmokeCohortSnapshot, SmokeCohortShopRow, SmokeCohortFunnelMetrics } from "./smoke-test-cohort";
import type { SmokeCohortSnapshot } from "./smoke-test-cohort";
export type { RevenueDistributionSnapshot } from "./revenue-distribution";
import type { RevenueDistributionSnapshot } from "./revenue-distribution";

export type FounderCockpitSnapshot = {
  money: FounderMoneyMetrics;
  inbox: FounderInboxCard[];
  smokeCohort: SmokeCohortSnapshot | null;
  revenueLoop: RevenueDistributionSnapshot | null;
};