/** Merchant price lines and Stripe Connect verification. Pure helpers, no database. */

export const PRICING_TYPES = ["flat", "deposit", "package", "tiered"] as const;
export type MerchantPricingType = (typeof PRICING_TYPES)[number];
export const COLLECTION_MODES = ["online", "in_person"] as const;
/** Platform take on online due-now (Gear Guardian LLC). Override with `AXIOM_PLATFORM_FEE_BPS` (150 = 1.5%). */
function readPlatformFeeBps(): number {
  const raw = process.env.AXIOM_PLATFORM_FEE_BPS;
  if (raw == null || String(raw).trim() === "") return 150;
  const parsed = Number.parseInt(String(raw).trim(), 10);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 10_000) return 150;
  return parsed;
}

export const GEAR_GUARDIAN_BPS = readPlatformFeeBps();
export const GEAR_GUARDIAN_FEE_PERCENT = GEAR_GUARDIAN_BPS / 100;

export function gearGuardianFeeCents(dueNowCents: number): number {
  const due = Math.max(0, Math.round(dueNowCents));
  if (due <= 0) return 0;
  const fee = Math.round((due * GEAR_GUARDIAN_BPS) / 10000);
  if (fee <= 0) return due >= 67 ? 1 : 0;
  return fee >= due ? Math.max(0, due - 1) : fee;
}
export type CollectionMode = (typeof COLLECTION_MODES)[number];
export type ConnectStanding = "none" | "pending" | "active";

export type MerchantPrice = {
  id: string;
  shopSlug: string;
  serviceName: string;
  pricingType: MerchantPricingType;
  priceAmount: number;
  activeDealsBanner: string;
  collectionMode: CollectionMode;
  updatedAt: string;
};

export function isPricingType(value: string): value is MerchantPricingType {
  return (PRICING_TYPES as readonly string[]).includes(value);
}

export function isCollectionMode(value: string): value is CollectionMode {
  return (COLLECTION_MODES as readonly string[]).includes(value);
}

/** Active means Stripe can charge the connected account. An account id without that is pending. */
export function connectStanding(input: {
  accountId: string | null;
  chargesEnabled: boolean;
}): ConnectStanding {
  if (!input.accountId) return "none";
  return input.chargesEnabled ? "active" : "pending";
}

export function centsFromAmount(amount: number): number {
  if (!Number.isFinite(amount) || amount < 0) return 0;
  return Math.round(amount * 100);
}

export function priceForService(rows: readonly MerchantPrice[], serviceName: string): MerchantPrice | null {
  const key = serviceName.trim().toLowerCase();
  return rows.find((row) => row.serviceName.trim().toLowerCase() === key) ?? null;
}

/**
 * What the guest is asked to pay on this visit.
 * In-person lines collect nothing online. A deposit line charges price_amount now.
 * Flat and package lines charge price_amount when collection is online.
 */
export function dueNowCents(row: MerchantPrice | null, serviceCents: number): number {
  if (!row) return Math.max(0, serviceCents);
  if (row.collectionMode === "in_person") return 0;
  return centsFromAmount(row.priceAmount);
}

export function listPriceCents(row: MerchantPrice | null, serviceCents: number): number {
  if (!row) return Math.max(0, serviceCents);
  return centsFromAmount(row.priceAmount);
}

export function pricingLabel(type: MerchantPricingType): string {
  if (type === "deposit") return "Deposit";
  if (type === "package" || type === "tiered") return "Package";
  return "Flat rate";
}
