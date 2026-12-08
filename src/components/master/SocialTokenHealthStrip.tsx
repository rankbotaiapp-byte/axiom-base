"use client";

import { useCallback, useEffect, useState } from "react";
import { useVisibleInterval } from "@/hooks/use-visible-interval";
import { masterDeskFetch } from "@/lib/axiom/master-desk-client";

type Alert = {
  shopId: string;
  slug: string;
  channel: string;
  expiresAt: string | null;
  status: string;
};

export function SocialTokenHealthStrip({ attached }: { attached: boolean }) {
  const [alerts, setAlerts] = useState<Alert[]>([]);

  const load = useCallback(async () => {
    if (!attached) return;
    const res = await masterDeskFetch("/api/master/social-health");
    if (!res.ok) return;
    const body = (await res.json()) as { alerts?: Alert[] };
    setAlerts(body.alerts ?? []);
  }, [attached]);

  useEffect(() => {
    if (!attached) {
      setAlerts([]);
      return;
    }
    void load();
  }, [attached, load]);

  useVisibleInterval(() => {
    void load();
  }, attached ? 60_000 : null);

  if (!attached || alerts.length === 0) return null;

  return (
    <section
      className="mt-4 rounded-2xl border border-[#ff2a3d]/35 bg-[#12080a]/80 p-4 text-sm text-[#ffb4bc]"
      role="alert"
    >
      <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#ff2a3d]">Social OAuth — expiring (&lt;7d)</p>
      <ul className="mt-2 space-y-1 text-xs text-white/80">
        {alerts.slice(0, 8).map((row) => (
          <li key={`${row.shopId}-${row.channel}`}>
            <span className="text-[#00ffcc]">{row.slug}</span> · {row.channel} · {row.status}
            {row.expiresAt ? ` · ${row.expiresAt.slice(0, 10)}` : " · no expiry on file"}
          </li>
        ))}
      </ul>
    </section>
  );
}