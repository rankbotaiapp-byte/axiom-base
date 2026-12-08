"use client";

import { useCallback, useEffect, useState } from "react";
import { masterDeskFetch } from "@/lib/axiom/master-desk-client";
import { bumpMasterTreasuryRefresh, MASTER_TREASURY_REFRESH_EVENT } from "@/lib/axiom/master-treasury-ui";
import { useVisibleInterval } from "@/hooks/use-visible-interval";
import type { MasterTreasuryPayload } from "@/lib/axiom/master-treasury.types";
import { HudCardSkeleton } from "@/components/master/MasterHudSkeleton";

function money(usd: number): string {
  return `$${usd.toFixed(2)}`;
}

export function LiveTreasuryBar({ refreshToken = 0 }: { refreshToken?: number }) {
  const [data, setData] = useState<MasterTreasuryPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const [depositDraft, setDepositDraft] = useState("100");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  const load = useCallback(async () => {
    const res = await masterDeskFetch("/api/master/treasury");
    if (!res.ok) {
      setNote(`Treasury ${res.status}`);
      setLoading(false);
      return;
    }
    setData((await res.json()) as MasterTreasuryPayload);
    setNote("");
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
  }, 15_000);

  async function syncTreasury() {
    setBusy(true);
    try {
      const res = await masterDeskFetch("/api/master/treasury", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "sync" }),
      });
      if (res.ok) setData((await res.json()) as MasterTreasuryPayload);
    } finally {
      setBusy(false);
    }
  }

  async function deposit() {
    const amountUsd = Number(depositDraft);
    if (!Number.isFinite(amountUsd) || amountUsd <= 0) return;
    setBusy(true);
    setNote("");
    try {
      const res = await masterDeskFetch("/api/master/treasury", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "deposit", amountUsd }),
      });
      const body = (await res.json()) as MasterTreasuryPayload & { error?: string };
      if (!res.ok) {
        setNote(body.error || "Deposit failed.");
        return;
      }
      setData(body);
      bumpMasterTreasuryRefresh();
    } finally {
      setBusy(false);
    }
  }

  const liquid = data?.totalLiquidUsd ?? 0;
  const operating = data?.operatingAccountUsd ?? 0;
  const stripeAvail = data?.stripeAvailableUsd ?? 0;
  const stripePending = data?.stripePendingUsd ?? 0;

  return (
    <section
      data-copilot-target="live-treasury-bar"
      className="mb-5 rounded-2xl border border-[#00ffcc]/30 bg-[#050507]/95 p-3 sm:p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="relative flex h-2.5 w-2.5">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#00ffcc] opacity-40" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[#00ffcc]" />
          </span>
          <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-[#00ffcc]">Treasury & operating balance</p>
        </div>
        <TreasurySyncActions busy={busy} onSync={() => void syncTreasury()} onDeposit={() => void deposit()} depositDraft={depositDraft} onDepositDraft={setDepositDraft} />
      </div>
      {loading && !data ? (
        <div className="mt-3">
          <HudCardSkeleton />
        </div>
      ) : (
        <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          <TreasuryStat label="Operating account (Gear Guardian LLC)" value={money(operating)} accent="text-[#FFE500]" />
          <TreasuryStat label="Stripe available" value={money(stripeAvail)} accent="text-[#00ffcc]" />
          <TreasuryStat label="Stripe pending" value={money(stripePending)} accent="text-white/80" />
          <TreasuryStat label="Total liquid runway" value={money(liquid)} accent="text-white" detail="Operating + Stripe available" />
        </div>
      )}
      <button
        type="button"
        onClick={() => setExpanded((open) => !open)}
        className="mt-3 font-mono text-[10px] uppercase tracking-[0.14em] text-[#00ffcc]/80 hover:text-[#00ffcc]"
      >
        {expanded ? "Hide recent ledger" : "Show recent ledger"} ({data?.ledger.length ?? 0})
      </button>
      {expanded ? (
        <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto font-mono text-[11px] text-white/65">
          {(data?.ledger ?? []).map((row) => (
            <li key={row.id} className="flex items-center justify-between gap-2 border-b border-white/5 py-1">
              <span className="truncate">
                <span className={row.direction === "in" ? "text-[#00ffcc]" : "text-[#ff2a3d]"}>
                  {row.direction === "in" ? "+" : "−"}
                  {money(row.amountUsd)}
                </span>{" "}
                {row.label}
              </span>
              <span className="shrink-0 text-white/35">{row.createdAt.slice(0, 10)}</span>
            </li>
          ))}
          {!data?.ledger.length ? <li className="text-white/40">No ledger rows yet — sync Stripe or log a vendor top-up.</li> : null}
        </ul>
      ) : null}
      {note ? <p className="mt-2 text-xs text-[#ff8a95]">{note}</p> : null}
    </section>
  );
}

function TreasuryStat({ label, value, accent, detail }: { label: string; value: string; accent: string; detail?: string }) {
  return (
    <div className="rounded-xl border border-white/10 bg-black/40 px-3 py-2">
      <p className="font-mono text-[9px] uppercase tracking-[0.12em] text-white/45">{label}</p>
      <p className={`mt-1 font-mono text-lg ${accent}`}>{value}</p>
      {detail ? <p className="mt-0.5 text-[10px] text-white/40">{detail}</p> : null}
    </div>
  );
}

function TreasurySyncActions({
  busy,
  onSync,
  onDeposit,
  depositDraft,
  onDepositDraft,
}: {
  busy: boolean;
  onSync: () => void;
  onDeposit: () => void;
  depositDraft: string;
  onDepositDraft: (value: string) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input
        type="number"
        min={1}
        step={1}
        value={depositDraft}
        onChange={(event) => onDepositDraft(event.target.value)}
        className="w-20 rounded-md border border-white/15 bg-black/50 px-2 py-1 font-mono text-xs text-white"
        aria-label="Deposit amount USD"
      />
      <button
        type="button"
        disabled={busy}
        onClick={onDeposit}
        className="rounded-full border border-[#FFE500]/55 bg-[#FFE500]/15 px-3 py-1 font-mono text-[10px] uppercase tracking-[0.12em] text-[#FFE500] disabled:opacity-40"
      >
        + Deposit
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={onSync}
        className="rounded-full border border-[#00ffcc]/40 px-3 py-1 font-mono text-[10px] uppercase tracking-[0.12em] text-[#00ffcc] disabled:opacity-40"
      >
        Sync live
      </button>
    </div>
  );
}