/** Closed-loop funnel metrics for Founder Cockpit (pure types). */

export type RevenueFunnelMetrics = {
  creativeImpressions: number;
  creativeClicks: number;
  bookingsAttributed: number;
  payoutCentsCollected: number;
  clickToBookRate: number | null;
  bookToPayoutRate: number | null;
};

export type RevenueDistributionShopRow = {
  shopSlug: string;
  businessName: string;
  situationTag: string;
  channel: string;
  campaignId: string;
  approvalState: string;
  mediaQaPassed: boolean;
  blockers: string[];
};

export type ReactivationDraft = {
  id: string;
  shopSlug: string;
  title: string;
  body: string;
  situationTag: string;
};

export type RevenueDistributionSnapshot = {
  metrics: RevenueFunnelMetrics;
  publishingQueue: RevenueDistributionShopRow[];
  reactivationDrafts: ReactivationDraft[];
  postJobReviewTriggers: number;
};