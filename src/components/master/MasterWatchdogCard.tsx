"use client";

import { useCallback, useEffect, useState } from "react";
import { useVisibleInterval } from "@/hooks/use-visible-interval";
import { masterDeskFetch } from "@/lib/axiom/master-desk-client";

type Incident = {
  id: string;
  shop_id: string | null;
  shop_name?: string | null;
  shop_slug?: string | null;
  subsystem: string;
  severity: string;
  diagnosis_code: string;
  summary: string;
  remediation_tier: number;
  action_taken: string;
  status: string;
  created_at: string;
};

type Sweep = {
  shops?: number;
  opened?: number;
  resolved?: number;
  ownerSms?: number;
  simulatedSms?: number;
  tokensRefreshed?: number;
  postsRetried?: number;
};

type Shot = {
  incidents?: Incident[];
  sweep?: Sweep;
};

function tone(row: Incident): string {
  if (row.remediation_tier >= 3 || row.status === "escalated") return "text-[#ff2a3d]";
  if (row.remediation_tier === 2 || row.status === "pending_owner") return "text-[#FFE500]";
  return "text-[#00ffcc]";
}

function List({ title, rows, empty }: { title: string; rows: Incident[]; empty: string }) {
  return (
    <div>
      <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-white/45">{title}</p>
      {rows.length === 0 ? (
        <p className="mt-2 text-sm text-white/40">{empty}</p>
      ) : (
        <ul className="mt-2 space-y-2">
          {rows.slice(0, 8).map((row) => (
            <li key={row.id} className="rounded-lg border border-white/10 bg-black/30 px-3 py-2">
              <p className={`font-mono text-[11px] uppercase tracking-[0.12em] ${tone(row)}`}>
                {row.subsystem} · t{row.remediation_tier} · {row.status}
              </p>
              <p className="mt-1 text-sm text-white/80">
                {row.shop_name || row.shop_slug || "Platform"} — {row.summary}
              </p>
              <p className="mt-1 font-mono text-[10px] text-white/40">
                {row.diagnosis_code} · {row.action_taken}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function MasterWatchdogCard({ attached }: { attached: boolean }) {
  const [shot, setShot] = useState<Shot | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!attached) return;
    const res = await masterDeskFetch("/api/master/watchdog");
    if (!res.ok) {
      setNote(`Watchdog desk ${res.status}`);
      return;
    }
    setShot((await res.json()) as Shot);
    setNote("");
  }, [attached]);

  useEffect(() => {
    void load();
  }, [load]);

  useVisibleInterval(() => {
    void load();
  }, 20_000);

  async function sweepNow() {
    if (!attached || busy) return;
    setBusy(true);
    try {
      const res = await masterDeskFetch("/api/master/watchdog", { method: "POST" });
      if (!res.ok) {
        setNote(`Sweep ${res.status}`);
        return;
      }
      setShot((await res.json()) as Shot);
      setNote("");
    } finally {
      setBusy(false);
    }
  }

  const incidents = shot?.incidents || [];
  const autoResolved = incidents.filter((row) => row.status === "auto_resolved" || row.remediation_tier === 1);
  const pendingOwner = incidents.filter((row) => row.status === "pending_owner" || row.remediation_tier === 2);
  const escalations = incidents.filter((row) => row.status === "escalated" || row.remediation_tier >= 3);
  const sweep = shot?.sweep;

  return (
    <section className="mt-4 rounded-2xl border border-[#00f2fe]/25 bg-white/[0.04] p-5 backdrop-blur-xl">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#00f2fe]">Autonomous master watchdog</p>
          <h2 className="mt-1 text-lg font-semibold">Self-healing ops · OAuth · Twilio · storefront · Stripe · treasury</h2>
        </div>
        <button
          type="button"
          disabled={!attached || busy}
          onClick={() => void sweepNow()}
          className="rounded-full border border-[#00f2fe]/50 px-4 py-2 font-mono text-[10px] uppercase tracking-[0.14em] text-[#00f2fe] disabled:opacity-40"
        >
          {busy ? "Sweeping…" : "Run Sweep Now"}
        </button>
      </div>
      {!attached ? (
        <p className="mt-3 text-sm text-white/50">Attach the master session to load live incidents.</p>
      ) : (
        <>
          {sweep ? (
            <p className="mt-3 font-mono text-[11px] text-white/55">
              Last sweep · {sweep.shops ?? 0} shops · {sweep.tokensRefreshed ?? 0} tokens · {sweep.postsRetried ?? 0}{" "}
              retries · {sweep.opened ?? 0} opened · {sweep.ownerSms ?? 0} owner SMS
            </p>
          ) : null}
          <div className="mt-4 grid gap-4 lg:grid-cols-3">
            <List title="Auto-resolved (tier 1)" rows={autoResolved} empty="No auto-fixes this window." />
            <List title="Pending owner reconnect (tier 2)" rows={pendingOwner} empty="No owner magic links waiting." />
            <List title="Tier 3 escalations" rows={escalations} empty="No platform escalations." />
          </div>
          {note ? <p className="mt-2 text-xs text-[#ffb020]">{note}</p> : null}
        </>
      )}
    </section>
  );
}
