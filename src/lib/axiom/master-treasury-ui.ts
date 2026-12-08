export const MASTER_TREASURY_REFRESH_EVENT = "axiom:master-treasury-refresh";
export const VENDOR_SPOTLIGHT_EVENT = "axiom:vendor-spotlight";

export function bumpMasterTreasuryRefresh(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(MASTER_TREASURY_REFRESH_EVENT));
}

export function spotlightVendorPay(vendorId: string): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(VENDOR_SPOTLIGHT_EVENT, { detail: { vendorId } }));
}