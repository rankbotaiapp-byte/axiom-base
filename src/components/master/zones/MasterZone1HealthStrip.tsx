"use client";

import { useCallback, useEffect, useState } from "react";
import { masterDeskFetch } from "@/lib/axiom/master-desk-client";
import { MASTER_TREASURY_REFRESH_EVENT } from "@/lib/axiom/master-treasury-ui";
import { useVisibleInterval } from "@/hooks/use-visible-interval";
import type { MasterTreasuryPayload, VendorRunwayCard, VendorRunwayPayload } from "@/lib/axiom/master-treasury.types";
import type { MasterTenant } from "@/lib/axiom/master-dashboard";
import { HudCardSkeleton } from "@/components/master/MasterHudSkeleton";

type Props = {
  refreshToken?: number;
  tenants: MasterTenant[];
};

function money(usd: number): string {
  return `$${usd.toFixed(2)}`;
}

function pillTone(status: VendorRunwayCard["status"]): string {
  if (status === "green") return "border-emerald-400/50 bg-emerald-400/10 text-emerald-200";
  if (status === "yellow") return "border-[#FFE500]/55 bg-[#FFE500]/10 text-[#FFE500]";
  return "border-[#ff2a3d]/55 bg-[#ff2a3d]/10 text-[#ff8a95]";
}

function vendorSubtext(vendor: VendorRunwayCard): string {
  const balance =
    vendor.liveBalanceUsd != null && Number.isFinite(vendor.liveBalanceUsd)
      ? vendor.liveBalanceUsd
      : vendor.trackedCreditUsd;
  if (vendor.status === "green") {
    return balance > 0 ? `About ${money(balance)} available` : "Connected and funded";
  }
  if (vendor.status === "yellow") {
    const due =
      vendor.renewalDueDays != null && vendor.renewalDueDays >= 0
        ? `Renews in ${vendor.renewalDueDays} day${vendor.renewalDueDays === 1 ? "" : "s"}`
        : "Balance getting low";
    return `${money(balance)} on account · ${due}`;
  }
  return `Below minimum · add about ${money(vendor.recommendedTopUpUsd)}`;
}

function activeShopBreakdown(tenants: MasterTenant[]) {
  let trials = 0;
  let monthly = 0;
  let lifetime = 0;
  for (const row of tenants) {
    const plan = row.plan.toLowerCase();
    if (row.subscriptionStatus === "trialing") trials += 1;
    else if (plan.includes("lifetime")) lifetime += 1;
    else if (row.subscriptionStatus === "active") monthly += 1;
  }
  return { trials, monthly, lifetime, total: trials + monthly + lifetime };
}

export function MasterZone1HealthStrip({ refreshToken = 0, tenants }: Props) {
  const [treasury, setTreasury] = useState<MasterTreasuryPayload | null>(null);
  const [runway, setRunway] = useState<VendorRunwayPayload | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const [tRes, vRes] = await Promise.all([
      masterDeskFetch("/api/master/treasury"),
      masterDeskFetch("/api/master/vendor-runway"),
    ]);
    if (tRes.ok) setTreasury((await tRes.json()) as MasterTreasuryPayload);
    if (vRes.ok) setRunway((await vRes.json()) as VendorRunwayPayload);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshToken]);

  useEffect(() => {
    const onRefresh = () => void load();
    window.addEventListener(MASTER_TREASURY_REFRESH_EVENT, onRefresh);
    return () => window.removeEventListener(MASTER_TREASURY_REFRESH_EVENT, onRefresh);
  }, [load]);

  useVisibleInterval(() => {
    void load();
  }, 20_000);

  const vendors = runway?.vendors ?? [];
  const monthlyBurn = vendors.reduce((sum, v) => sum + v.monthlyMinimumUsd, 0);
  const liquid = treasury?.totalLiquidUsd ?? 0;
  const runwayMonths = monthlyBurn > 0 ? liquid / monthlyBurn : 0;
  const shops = activeShopBreakdown(tenants);

  return (
    <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:p-5" data-copilot-target="live-treasury-bar">
      <h2 className="text-sm font-semibold text-white/90">Account health & money</h2>
      <p className="mt-1 text-xs text-white/45">Live balances from your treasury and vendor runway feeds.</p>
      {loading && !treasury ? (
        <div className="mt-4">
          <HudCardSkeleton />
        </div>
      ) : (
        <>
          <MoneySummaryRow liquid={liquid} runwayMonths={runwayMonths} runwayLabel={monthlyBurn} shops={shops} />
          <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
            {vendors.map((vendor) => (
              <div
                key={vendor.vendorId}
                data-copilot-target={`vendor-${vendor.vendorId}`}
                className={`rounded-xl border px-3 py-2.5 ${pillTone(vendor.status)}`}
              >
                <p className="text-sm font-semibold">{vendor.label}</p>
                <p className="mt-1 text-[11px] leading-snug opacity-90">{vendorSubtext(vendor)}</p>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

function MoneySummaryRow({
  liquid,
  runwayMonths,
  runwayLabel,
  shops,
}: {
  liquid: number;
  runwayMonths: number;
  runwayLabel: number;
  shops: ReturnType<typeof activeShopBreakdown>;
}) {
  return (
    <div className="mt-4 grid gap-3 lg:grid-cols-3">
      <MoneyBlock
        label="Current balance"
        value={money(liquid)}
        detail="Operating cash plus Stripe available"
      />
      <MoneyBlock
        label="Vendor runway"
        value={runwayMonths >= 1 ? `${runwayMonths.toFixed(1)} mo` : runwayMonths > 0 ? `${Math.round(runwayMonths * 30)} days` : "—"}
        detail={`About ${money(runwayLabel)} / month across all vendors`}
      />
      <MoneyBlock
        label="Active shops"
        value={String(shops.total)}
        detail={`${shops.trials} on $1 trial · ${shops.monthly} at $150/mo · ${shops.lifetime} lifetime buyouts`}
      />
    </div>
  );
}

function MoneyBlock({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="rounded-xl border border-[#00ffcc]/25 bg-black/35 px-4 py-3">
      <p className="text-xs text-white/50">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight text-[#00ffcc]">{value}</p>
      <p className="mt-1 text-[11px] leading-snug text-white/45">{detail}</p>
    </div>
  );
}