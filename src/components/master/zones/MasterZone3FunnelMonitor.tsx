"use client";

import { useCallback, useEffect, useState } from "react";
import { masterDeskFetch } from "@/lib/axiom/master-desk-client";
import { useVisibleInterval } from "@/hooks/use-visible-interval";

type GrowthCounts = {
  dwell_ms?: number;
  help_sim_used?: number;
  clicked?: number;
  checkout_opened?: number;
  dollar_unlocked?: number;
  sent?: number;
  unsubscribed?: number;
};

type CockpitStats = {
  live: boolean;
  sentToday: number;
  dailyCap: number;
  queuedPending: number;
};

type FeedRow = {
  id: string;
  businessName: string;
  eventType: string;
  payloadSnippet: string;
  createdAt: string;
};

const STEP_LABELS: { key: string; label: string }[] = [
  { key: "queued", label: "Queued" },
  { key: "sent", label: "Sent" },
  { key: "delivered", label: "Delivered" },
  { key: "clicked_demo", label: "Clicked" },
  { key: "replied", label: "Replied" },
  { key: "unlocked_1_dollar", label: "Claimed $1" },
];

function eventLabel(type: string): string {
  if (type === "replied") return "Reply";
  if (type === "unsubscribed") return "Opt-out";
  if (type === "unlocked_1_dollar") return "$1 claimed";
  if (type === "clicked_demo") return "Clicked demo";
  return type.replace(/_/g, " ");
}

export function MasterZone3FunnelMonitor() {
  const [live, setLive] = useState(false);
  const [landing, setLanding] = useState<GrowthCounts>({});
  const [cockpit, setCockpit] = useState<CockpitStats | null>(null);
  const [steps, setSteps] = useState<Record<string, number>>({});
  const [feed, setFeed] = useState<FeedRow[]>([]);
  const [note, setNote] = useState("");

  const load = useCallback(async () => {
    const [growthRes, cockpitRes, modeRes, eventsRes] = await Promise.all([
      masterDeskFetch("/api/master/growth"),
      masterDeskFetch("/api/master/cockpit"),
      masterDeskFetch("/api/master/outreach/mode"),
      masterDeskFetch("/api/master/outreach/events?limit=12"),
    ]);

    if (growthRes.ok) {
      const body = (await growthRes.json()) as { overall?: { counts?: GrowthCounts } };
      setLanding(body.overall?.counts ?? {});
    }

    if (modeRes.ok) {
      const mode = (await modeRes.json()) as { label?: string };
      setLive(mode.label === "LIVE MODE");
    }

    let cockpitStats: CockpitStats | null = null;
    if (cockpitRes.ok) {
      const body = (await cockpitRes.json()) as { stats?: CockpitStats };
      cockpitStats = body.stats ?? null;
    }
    setCockpit(cockpitStats);

    if (eventsRes.ok) {
      const body = (await eventsRes.json()) as {
        events?: FeedRow[];
        counts?: Record<string, number>;
      };
      const counts = { ...(body.counts ?? {}) };
      if (cockpitStats) counts.queued = cockpitStats.queuedPending;
      setSteps(counts);
      setFeed(body.events ?? []);
    }

    setNote("");
  }, []);

  useEffect(() => {
    void load().catch(() => setNote("Some funnel data is still loading."));
  }, [load]);

  useVisibleInterval(() => {
    void load();
  }, 25_000);

  const cap = cockpit?.dailyCap ?? 0;
  const sentToday = cockpit?.sentToday ?? 0;

  return (
    <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-white/90">Landing page & outreach funnel</h2>
        <span
          className={`rounded-full px-3 py-1 text-[11px] font-semibold uppercase tracking-wide ${
            live ? "bg-emerald-400/15 text-emerald-300" : "bg-[#FFE500]/15 text-[#FFE500]"
          }`}
        >
          {live ? "Live outreach" : "Simulation"}
        </span>
      </div>
      {note ? <p className="mt-2 text-xs text-white/45">{note}</p> : null}

      <p className="mt-4 text-xs font-medium text-white/50">rankbotapp.com · last 30 days (growth feed)</p>
      <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
        <MetricCard label="Page visits" value={landing.dwell_ms ?? 0} />
        <MetricCard label="Carousel & HELP uses" value={landing.help_sim_used ?? 0} />
        <MetricCard label="Preview opens" value={landing.clicked ?? 0} />
        <MetricCard label="$1 checkout starts" value={landing.checkout_opened ?? 0} />
        <MetricCard label="Paid activations" value={landing.dollar_unlocked ?? 0} />
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-3 text-sm text-white/65">
        <span>Daily send cap</span>
        <div className="h-2 min-w-[140px] flex-1 max-w-md overflow-hidden rounded-full bg-white/10">
          <div
            className="h-full rounded-full bg-[#00ffcc]"
            style={{ width: cap > 0 ? `${Math.min(100, Math.round((sentToday / cap) * 100))}%` : "0%" }}
          />
        </div>
        <span className="text-white/80">
          {sentToday} of {cap || "—"} today
        </span>
      </div>

      <p className="mt-5 text-xs font-medium text-white/50">Outreach sequence · today</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {STEP_LABELS.map((step, index) => {
          const n = steps[step.key] ?? 0;
          return (
            <div key={step.key} className="flex items-center gap-2">
              {index > 0 ? <span className="text-white/25">→</span> : null}
              <div className="rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-center">
                <p className="text-[10px] uppercase tracking-wide text-white/45">{step.label}</p>
                <p className="text-lg font-semibold text-white">{n}</p>
              </div>
            </div>
          );
        })}
      </div>

      <p className="mt-5 text-xs font-medium text-white/50">Recent replies & opt-outs</p>
      <ul className="mt-2 max-h-40 space-y-2 overflow-y-auto text-sm">
        {feed
          .filter((row) => /replied|unsubscribed|bounced/i.test(row.eventType))
          .slice(0, 8)
          .map((row) => (
            <li key={row.id} className="flex flex-wrap justify-between gap-2 rounded-lg border border-white/8 bg-black/25 px-3 py-2">
              <span className="text-white/85">{row.businessName || "Unknown business"}</span>
              <span className="text-white/45">{eventLabel(row.eventType)}</span>
            </li>
          ))}
        {!feed.some((row) => /replied|unsubscribed/i.test(row.eventType)) ? (
          <li className="text-white/40">No new replies or opt-outs in the latest feed.</li>
        ) : null}
      </ul>
    </section>
  );
}

function MetricCard({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border border-white/10 bg-black/30 px-3 py-2">
      <p className="text-[10px] text-white/45">{label}</p>
      <p className="mt-1 text-xl font-semibold text-white">{value}</p>
    </div>
  );
}