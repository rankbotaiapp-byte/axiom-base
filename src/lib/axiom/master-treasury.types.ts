import type { VendorRunwayId, VendorRunwayStatus } from "@/lib/axiom/master-vendor-runway";

export type TreasuryHealthStatus = "healthy" | "low" | "connected" | "missing_key" | "error";

export type TreasuryHealthVendorId = "zernio" | "twilio" | "replicate" | "stripe" | "supabase";

export type TreasuryHealthCard = {
  vendorId: TreasuryHealthVendorId;
  label: string;
  ok: boolean;
  status: TreasuryHealthStatus;
  balanceDisplay: string;
  detail: string;
  latencyMs: number;
};

export type TreasuryHealth = {
  checkedAt: string;
  vendors: TreasuryHealthCard[];
  totalLiquidUsd: number | null;
  monthlyMinimumUsd: number;
};

export type TreasuryLedgerEntry = {
  id: string;
  direction: "in" | "out";
  amountUsd: number;
  category: string;
  label: string;
  vendorId: string | null;
  stripeRef: string;
  createdAt: string;
};

export type MasterTreasuryPayload = {
  stripeAvailableUsd: number;
  stripePendingUsd: number;
  operatingAccountUsd: number;
  totalLiquidUsd: number;
  ledger: TreasuryLedgerEntry[];
  fetchedAt: string;
};

export type VendorRunwayCard = {
  vendorId: VendorRunwayId;
  label: string;
  billingUrl: string;
  liveBalanceUsd: number | null;
  trackedCreditUsd: number;
  monthlyMinimumUsd: number;
  nextRenewalDate: string | null;
  renewalDueDays: number | null;
  status: VendorRunwayStatus;
  statusLabel: string;
  recommendedTopUpUsd: number;
};

export type VendorRunwayPayload = {
  vendors: VendorRunwayCard[];
  operatingAccountUsd: number;
  fetchedAt: string;
};