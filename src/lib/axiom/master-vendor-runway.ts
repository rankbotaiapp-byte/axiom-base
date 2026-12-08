/** Pure vendor runway labels, thresholds, and Co-Pilot ranking (no I/O). */

export const VENDOR_RUNWAY_IDS = [
  "twilio",
  "replicate",
  "supabase",
  "vercel",
  "zernio",
  "resend",
  "stripe",
] as const;

export type VendorRunwayId = (typeof VENDOR_RUNWAY_IDS)[number];

export type VendorRunwayStatus = "green" | "yellow" | "red";

export type VendorBillingMeta = {
  id: VendorRunwayId;
  label: string;
  billingUrl: string;
  defaultMinimumUsd: number;
};

export const VENDOR_BILLING: Record<VendorRunwayId, VendorBillingMeta> = {
  twilio: {
    id: "twilio",
    label: "Twilio",
    billingUrl: "https://console.twilio.com/us1/billing/manage-billing/billing-overview",
    defaultMinimumUsd: 25,
  },
  replicate: {
    id: "replicate",
    label: "Replicate",
    billingUrl: "https://replicate.com/account/billing",
    defaultMinimumUsd: 20,
  },
  supabase: {
    id: "supabase",
    label: "Supabase",
    billingUrl: "https://supabase.com/dashboard/org/_/billing",
    defaultMinimumUsd: 25,
  },
  vercel: {
    id: "vercel",
    label: "Vercel",
    billingUrl: "https://vercel.com/dashboard/billing",
    defaultMinimumUsd: 20,
  },
  zernio: {
    id: "zernio",
    label: "Zernio",
    billingUrl: "https://zernio.com/dashboard/settings/billing",
    defaultMinimumUsd: 15,
  },
  resend: {
    id: "resend",
    label: "Resend",
    billingUrl: "https://resend.com/settings/billing",
    defaultMinimumUsd: 10,
  },
  stripe: {
    id: "stripe",
    label: "Stripe",
    billingUrl: "https://dashboard.stripe.com/balance/overview",
    defaultMinimumUsd: 50,
  },
};

export type VendorRunwayInput = {
  vendorId: VendorRunwayId;
  liveBalanceUsd: number | null;
  trackedCreditUsd: number;
  monthlyMinimumUsd: number;
  nextRenewalDate: string | null;
  renewalDueDays: number | null;
};

export function daysUntilRenewal(isoDate: string | null, now = new Date()): number | null {
  if (!isoDate) return null;
  const target = new Date(`${isoDate}T12:00:00Z`);
  if (Number.isNaN(target.getTime())) return null;
  const ms = target.getTime() - now.getTime();
  return Math.ceil(ms / (1000 * 60 * 60 * 24));
}

export function classifyVendorRunway(row: VendorRunwayInput, now = new Date()): VendorRunwayStatus {
  const min = row.monthlyMinimumUsd > 0 ? row.monthlyMinimumUsd : VENDOR_BILLING[row.vendorId].defaultMinimumUsd;
  const balance =
    row.liveBalanceUsd != null && Number.isFinite(row.liveBalanceUsd)
      ? row.liveBalanceUsd
      : row.trackedCreditUsd;
  const dueDays = row.renewalDueDays ?? daysUntilRenewal(row.nextRenewalDate, now);

  if (dueDays != null && dueDays < 0) return "red";
  if (balance < min) return "red";
  if (dueDays != null && dueDays <= 5) return "yellow";
  if (balance < min * 1.25) return "yellow";
  return "green";
}

export function recommendedTopUpUsd(row: VendorRunwayInput, status: VendorRunwayStatus): number {
  const min = row.monthlyMinimumUsd > 0 ? row.monthlyMinimumUsd : VENDOR_BILLING[row.vendorId].defaultMinimumUsd;
  if (status === "green") return 25;
  const balance =
    row.liveBalanceUsd != null && Number.isFinite(row.liveBalanceUsd)
      ? row.liveBalanceUsd
      : row.trackedCreditUsd;
  const gap = Math.max(0, min * 1.5 - balance);
  if (gap <= 15) return 15;
  if (gap <= 25) return 25;
  if (gap <= 50) return 50;
  return 100;
}

export type VendorRunwayCopilotRow = {
  vendorId: VendorRunwayId;
  label: string;
  status: VendorRunwayStatus;
  recommendedTopUpUsd: number;
  why: string;
};

export function pickVendorCopilotPriority(rows: VendorRunwayCopilotRow[]): VendorRunwayCopilotRow | null {
  const reds = rows.filter((r) => r.status === "red").sort((a, b) => a.label.localeCompare(b.label));
  if (reds[0]) return reds[0];
  const yellows = rows.filter((r) => r.status === "yellow").sort((a, b) => a.label.localeCompare(b.label));
  return yellows[0] ?? null;
}

export function vendorStatusRank(status: VendorRunwayStatus): number {
  if (status === "red") return 0;
  if (status === "yellow") return 1;
  return 2;
}