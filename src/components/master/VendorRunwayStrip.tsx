"use client";

import { useCallback, useEffect, useState } from "react";
import { masterDeskFetch } from "@/lib/axiom/master-desk-client";
import {
  MASTER_TREASURY_REFRESH_EVENT,
  VENDOR_SPOTLIGHT_EVENT,
  bumpMasterTreasuryRefresh,
} from "@/lib/axiom/master-treasury-ui";
import { useVisibleInterval } from "@/hooks/use-visible-interval";
import type { VendorRunwayCard, VendorRunwayPayload } from "@/lib/axiom/master-treasury.types";
import { VendorCardSkeleton } from "@/components/master/MasterHudSkeleton";

const PRESETS = [15, 25, 50, 100] as const;

function borderFor(status: VendorRunwayCard["status"]): string {
  if (status === "red") return "border-[#ff2a55] shadow-[0_0_24px_rgba(255,42,85,0.35)] animate-pulse";
  if (status === "yellow") return "border-[#FFE500]/70";
  return "border-[#00ffcc]/45";
}

export function VendorRunwayStrip({ refreshToken = 0 }: { refreshToken?: number }) {
  const [payload, setPayload] = useState<VendorRunwayPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [openVendor, setOpenVendor] = useState<string | null>(null);
  const [amounts, setAmounts] = useState<Record<string, number>>({});
  const [custom, setCustom] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState("");

  const load = useCallback(async () => {
    const res = await masterDeskFetch("/api/master/vendor-runway");
    if (!res.ok) {
      setNote(`Runway ${res.status}`);
      setLoading(false);
      return;
    }
    const body = (await res.json()) as VendorRunwayPayload;
    setPayload(body);
    setNote("");
    setLoading(false);
    setAmounts((prev) => {
      const next = { ...prev };
      for (const vendor of body.vendors) {
        if (!next[vendor.vendorId]) next[vendor.vendorId] = vendor.recommendedTopUpUsd;
      }
      return next;
    });
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshToken]);

  useEffect(() => {
    const onRefresh = () => void load();
    window.addEventListener(MASTER_TREASURY_REFRESH_EVENT, onRefresh);
    return () => window.removeEventListener(MASTER_TREASURY_REFRESH_EVENT, onRefresh);
  }, [load]);

  useEffect(() => {
    const onSpotlight = (event: Event) => {
      const vendorId = (event as CustomEvent<{ vendorId?: string }>).detail?.vendorId;
      if (!vendorId) return;
      setOpenVendor(vendorId);
      const el = document.querySelector(`[data-copilot-target="vendor-${vendorId}"]`);
      el?.setAttribute("data-copilot-spotlight", "true");
      window.setTimeout(() => el?.removeAttribute("data-copilot-spotlight"), 6000);
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
    };
    window.addEventListener(VENDOR_SPOTLIGHT_EVENT, onSpotlight);
    return () => window.removeEventListener(VENDOR_SPOTLIGHT_EVENT, onSpotlight);
  }, []);

  useVisibleInterval(() => {
    void load();
  }, 15_000);

  async function confirmPay(vendor: VendorRunwayCard) {
    const amountUsd = amounts[vendor.vendorId] ?? vendor.recommendedTopUpUsd;
    if (!Number.isFinite(amountUsd) || amountUsd <= 0) return;
    const ok = window.confirm(
      `Log $${amountUsd.toFixed(2)} paid to ${vendor.label} from the Gear Guardian operating account?`,
    );
    if (!ok) return;
    setBusy(vendor.vendorId);
    setNote("");
    try {
      const res = await masterDeskFetch("/api/master/vendor-runway", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ vendorId: vendor.vendorId, amountUsd, action: "top_up" }),
      });
      const body = (await res.json()) as { error?: string; runway?: VendorRunwayPayload };
      if (!res.ok) {
        setNote(body.error || "Top-up failed.");
        return;
      }
      if (body.runway) setPayload(body.runway);
      bumpMasterTreasuryRefresh();
      await load();
    } finally {
      setBusy(null);
    }
  }

  async function payViaCard(vendor: VendorRunwayCard) {
    const amountUsd = amounts[vendor.vendorId] ?? vendor.recommendedTopUpUsd;
    try {
      await navigator.clipboard.writeText(amountUsd.toFixed(2));
    } catch {
      /* clipboard optional */
    }
    window.open(vendor.billingUrl, "_blank", "noopener,noreferrer");
    await confirmPay(vendor);
  }

  const vendors = payload?.vendors ?? [];

  return (
    <section className="mt-4" data-copilot-target="vendor-runway-strip">
      <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#00ffcc]">Vendor runway & top-up</p>
      {loading && vendors.length === 0 ? (
        <VendorCardSkeleton />
      ) : (
      <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-4 2xl:grid-cols-7">
        {vendors.map((vendor) => {
          const amount = amounts[vendor.vendorId] ?? vendor.recommendedTopUpUsd;
          const balance =
            vendor.liveBalanceUsd != null && Number.isFinite(vendor.liveBalanceUsd)
              ? vendor.liveBalanceUsd
              : vendor.trackedCreditUsd;
          const open = openVendor === vendor.vendorId;
          return (
            <article
              key={vendor.vendorId}
              data-copilot-target={`vendor-${vendor.vendorId}`}
              className={`rounded-xl border bg-black/45 p-3 ${borderFor(vendor.status)}`}
            >
              <button type="button" className="w-full text-left" onClick={() => setOpenVendor(open ? null : vendor.vendorId)}>
                <div className="flex items-start justify-between gap-2">
                  <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-white">{vendor.label}</p>
                  {vendor.status === "red" ? (
                    <span className="rounded-full bg-[#ff2a55]/20 px-2 py-0.5 font-mono text-[8px] uppercase text-[#ff6b85]">
                      Pay now
                    </span>
                  ) : (
                    <span className="font-mono text-[8px] uppercase text-white/45">{vendor.statusLabel}</span>
                  )}
                </div>
                <p className="mt-2 font-mono text-sm text-[#00ffcc]">${balance.toFixed(2)}</p>
                <p className="mt-1 text-[10px] text-white/45">Min ${vendor.monthlyMinimumUsd.toFixed(0)}</p>
              </button>
              {open ? (
                <div className="mt-3 border-t border-white/10 pt-3">
                  <div className="flex flex-wrap gap-1.5">
                    {PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setAmounts((prev) => ({ ...prev, [vendor.vendorId]: preset }))}
                        className={`rounded-full border px-2 py-0.5 font-mono text-[10px] ${
                          amount === preset ? "border-[#FFE500] text-[#FFE500]" : "border-white/20 text-white/55"
                        }`}
                      >
                        ${preset}
                      </button>
                    ))}
                  </div>
                  <label className="mt-2 grid gap-1">
                    <span className="font-mono text-[9px] uppercase text-white/40">Custom</span>
                    <input
                      type="number"
                      min={1}
                      value={custom[vendor.vendorId] ?? ""}
                      placeholder={String(amount)}
                      onChange={(event) => {
                        const value = event.target.value;
                        setCustom((prev) => ({ ...prev, [vendor.vendorId]: value }));
                        const n = Number(value);
                        if (Number.isFinite(n) && n > 0) {
                          setAmounts((prev) => ({ ...prev, [vendor.vendorId]: n }));
                        }
                      }}
                      className="rounded-md border border-white/15 bg-[#050507] px-2 py-1 font-mono text-xs text-white"
                    />
                  </label>
                  <button
                    type="button"
                    disabled={busy === vendor.vendorId}
                    onClick={() => void payViaCard(vendor)}
                    className="mt-3 w-full rounded-lg border border-[#FFE500]/60 bg-[#FFE500] px-3 py-2 font-mono text-[10px] uppercase tracking-[0.12em] text-[#050507] hover:bg-[#ffe94d] disabled:opacity-50"
                  >
                    {busy === vendor.vendorId ? "Logging…" : `Pay $${amount.toFixed(0)} via Gear Guardian Card ↗`}
                  </button>
                </div>
              ) : null}
            </article>
          );
        })}
      </div>
      )}
      {note ? <p className="mt-2 text-xs text-[#ff8a95]">{note}</p> : null}
    </section>
  );
}