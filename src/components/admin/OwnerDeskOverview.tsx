"use client";

import { useEffect, useState } from "react";
import { formatPipelineDollars } from "@/lib/axiom/cha-ching-metrics";
import type { AttributionBucket, ConnectionPill, OwnerDeskPulse } from "@/lib/axiom/owner-desk-pulse";

function Kpi({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="min-w-0 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-3">
      <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-white/50">{label}</p>
      <p className="mt-1 truncate font-display text-2xl tabular leading-none text-[#00f2fe]">{value}</p>
      {hint ? <p className="mt-1 text-[11px] text-white/45">{hint}</p> : null}
    </div>
  );
}

function pillClass(state: ConnectionPill["state"]): string {
  if (state === "connected") return "border-emerald-400/40 text-emerald-300";
  if (state === "reconnect") return "border-[#ff2a3d]/40 text-[#ff8a95]";
  return "border-amber-400/35 text-amber-200";
}

function BucketList({ title, rows }: { title: string; rows: AttributionBucket[] }) {
  return (
    <div className="min-w-0 rounded-xl border border-white/10 bg-white/[0.03] p-3">
      <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-white/50">{title}</p>
      {rows.length === 0 ? (
        <p className="mt-2 text-sm text-white/45">No attributed traffic yet.</p>
      ) : (
        <ul className="mt-2 grid gap-1.5">
          {rows.map((row) => (
            <li key={row.key} className="flex min-w-0 items-center justify-between gap-2 text-sm">
              <span className="truncate text-white/80">{row.key}</span>
              <span className="shrink-0 font-mono text-[11px] text-[#00f2fe]">
                {row.clicks} clicks · {row.bookings} booked
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function OwnerDeskOverview({ slug }: { slug: string }) {
  const [pulse, setPulse] = useState<OwnerDeskPulse | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      void fetch(`/api/tenant/owner-pulse?slug=${encodeURIComponent(slug)}`, {
        credentials: "same-origin",
        cache: "no-store",
      })
        .then(async (res) => {
          const json = (await res.json().catch(() => null)) as { ok?: boolean; pulse?: OwnerDeskPulse; error?: string } | null;
          if (cancelled) return;
          if (!res.ok || !json?.pulse) {
            setError(json?.error || "Pulse is waiting on this shop.");
            return;
          }
          setError("");
          setPulse(json.pulse);
        })
        .catch(() => {
          if (!cancelled) setError("Pulse is waiting on this shop.");
        });
    };
    load();
    const timer = window.setInterval(load, 15_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [slug]);

  const roi = pulse?.roi;
  const pipeline = roi ? Math.max(roi.paidRevenueCents, roi.pipelineRevenueCents) : 0;

  return (
    <section className="grid max-w-full gap-4 overflow-x-hidden" data-owner-desk="overview" aria-label="Live pulse">
      <div className="flex max-w-full flex-wrap gap-2">
        {(pulse?.connections ?? []).map((pill) => (
          <span
            key={pill.platform}
            className={`rounded-full border px-3 py-1 font-mono text-[10px] uppercase tracking-[0.12em] ${pillClass(pill.state)}`}
          >
            {pill.label} · {pill.state}
          </span>
        ))}
      </div>
      {error ? <p className="text-sm text-white/50">{error}</p> : null}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Kpi label="Views" value={String(pulse?.views ?? 0)} hint={`${pulse?.viewsToday ?? 0} today · last 7 days`} />
        <Kpi label="Tap to call" value={String(pulse?.tapToCall ?? 0)} hint={`${pulse?.tapToCallToday ?? 0} today`} />
        <Kpi label="Service taps" value={String(pulse?.serviceSelections ?? 0)} hint={`${pulse?.serviceSelectionsToday ?? 0} today`} />
        <Kpi label="Micro-commits" value={String(pulse?.microCommits ?? 0)} hint={`${pulse?.microCommitsToday ?? 0} today`} />
        <Kpi label="Bookings" value={String(pulse?.bookingCompletions ?? 0)} hint={`${pulse?.bookingCompletionsToday ?? 0} today`} />
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        <Kpi
          label="Booked jobs today"
          value={String(roi?.jobsBookedToday ?? 0)}
          hint="Live jobs only"
        />
        <Kpi label="Estimated value" value={formatPipelineDollars(pipeline)} hint="Booked + rescued" />
        <Kpi
          label="Net vs $150/mo"
          value={formatPipelineDollars(roi?.netRoiCents ?? -15000)}
          hint="Verified revenue minus plan"
        />
      </div>
      <div className="grid gap-3 lg:grid-cols-3">
        <BucketList title="By tile" rows={pulse?.byTile ?? []} />
        <BucketList title="By campaign" rows={pulse?.byCampaign ?? []} />
        <BucketList title="By post" rows={pulse?.byPost ?? []} />
      </div>
      <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
        <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-white/50">Funnel feed</p>
        {(pulse?.feed.length ?? 0) === 0 ? (
          <p className="mt-2 text-sm text-white/45">Attributed bookings will land here.</p>
        ) : (
          <ul className="mt-2 grid gap-2">
            {pulse!.feed.map((row, index) => (
              <li key={`${row.at}-${index}`} className="flex min-w-0 items-center justify-between gap-2 text-sm">
                <span className="truncate text-white/80">
                  {row.source} · {row.service}
                </span>
                <span className="shrink-0 font-mono text-[10px] text-white/45">
                  {row.at ? new Date(row.at).toLocaleString() : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
