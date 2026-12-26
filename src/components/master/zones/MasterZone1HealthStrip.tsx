"use client";

import { useEffect } from "react";
import { MASTER_TREASURY_REFRESH_EVENT } from "@/lib/axiom/master-treasury-ui";
import type { TreasuryHealth, TreasuryHealthCard, TreasuryHealthVendorId } from "@/lib/axiom/master-treasury.types";
import type { MasterTenant } from "@/lib/axiom/master-dashboard";
import type { MasterFeed } from "../useMasterFeed";

type Props = {
  feed: MasterFeed<TreasuryHealth>;
  tenants: MasterTenant[];
};

const VENDOR_SLOTS: Array<{ vendorId: TreasuryHealthVendorId; label: string }> = [
  { vendorId: "zernio", label: "Zernio" },
  { vendorId: "twilio", label: "Twilio" },
  { vendorId: "replicate", label: "Replicate" },
  { vendorId: "stripe", label: "Stripe" },
  { vendorId: "supabase", label: "Supabase" },
];

function money(usd: number): string {
  return `$${usd.toFixed(2)}`;
}

function pillTone(status: TreasuryHealthCard["status"]): string {
  if (status === "healthy" || status === "connected") return "border-emerald-400/50 bg-emerald-400/10 text-emerald-200";
  if (status === "low") return "border-[#FFE500]/55 bg-[#FFE500]/10 text-[#FFE500]";
  return "border-[#ff2a3d]/55 bg-[#ff2a3d]/10 text-[#ff8a95]";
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

export function MasterZone1HealthStrip({ feed, tenants }: Props) {
  const { data, loading, failed, error, refresh } = feed;
  useEffect(() => {
    const onRefresh = () => void refresh();
    window.addEventListener(MASTER_TREASURY_REFRESH_EVENT, onRefresh);
    return () => window.removeEventListener(MASTER_TREASURY_REFRESH_EVENT, onRefresh);
  }, [refresh]);

  const monthlyBurn = data?.monthlyMinimumUsd ?? 0;
  const liquid = data?.totalLiquidUsd ?? null;
  const runwayMonths = monthlyBurn > 0 && liquid !== null ? liquid / monthlyBurn : 0;
  const shops = activeShopBreakdown(tenants);
  const byId = new Map((data?.vendors ?? []).map((row) => [row.vendorId, row]));

  return (
    <section
      data-testid="account-health-money"
      className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:p-5"
      data-copilot-target="live-treasury-bar"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-white/90">Account health & money</h2>
          {data ? (
            <p className="mt-1 text-xs text-white/60">
              Last checked <time dateTime={data.checkedAt}>{new Date(data.checkedAt).toLocaleString()}</time>
            </p>
          ) : (
            <p className="mt-1 text-xs text-white/45" role="status">
              {loading ? "Loading balances…" : failed ? error || "Could not load balances." : ""}
            </p>
          )}
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void refresh()}
          className="min-h-11 rounded-xl border border-white/15 px-4 text-xs hover:border-[#00ffcc] disabled:opacity-60"
        >
          Refresh balances
        </button>
      </div>
      <MoneySummaryRow liquid={liquid} runwayMonths={runwayMonths} runwayLabel={monthlyBurn} shops={shops} />
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {VENDOR_SLOTS.map((slot) => {
          const vendor = byId.get(slot.vendorId);
          const needsRetry = !vendor || vendor.status === "error" || vendor.status === "missing_key" || failed;
          return (
            <div
              key={slot.vendorId}
              data-copilot-target={`vendor-${slot.vendorId}`}
              className="rounded-xl border border-white/10 bg-black/30 p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">{slot.label}</h3>
                <span className={`rounded-full border px-2 py-0.5 text-xs ${pillTone(vendor?.status ?? (failed ? "error" : "healthy"))}`}>
                  {vendor ? vendor.status.replace("_", " ") : loading ? "loading" : "error"}
                </span>
              </div>
              <p className="mt-3 text-xl font-semibold tabular-nums">{vendor?.balanceDisplay ?? "—"}</p>
              <p className="mt-1 text-xs text-white/60">
                {vendor?.detail ?? (loading ? "Waiting on vendor…" : error || "Could not reach this vendor.")}
              </p>
              {vendor && vendor.latencyMs >= 0 ? (
                <p className="mt-1 text-[10px] uppercase tracking-wider text-white/35">{vendor.latencyMs} ms</p>
              ) : null}
              {needsRetry && !loading ? (
                <button
                  type="button"
                  onClick={() => void refresh()}
                  className="mt-3 min-h-11 w-full rounded-lg border border-white/15 px-3 text-xs hover:border-[#00ffcc]"
                >
                  Retry {slot.label}
                </button>
              ) : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function MoneySummaryRow({
  liquid,
  runwayMonths,
  runwayLabel,
  shops,
}: {
  liquid: number | null;
  runwayMonths: number;
  runwayLabel: number;
  shops: ReturnType<typeof activeShopBreakdown>;
}) {
  return (
    <div className="mt-4 grid gap-3 lg:grid-cols-3">
      <MoneyBlock
        label="Current balance"
        value={liquid === null ? "—" : money(liquid)}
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
