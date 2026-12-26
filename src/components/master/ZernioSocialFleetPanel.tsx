"use client";

import { useCallback, useEffect, useState } from "react";
import { useVisibleInterval } from "@/hooks/use-visible-interval";
import { masterDeskFetch } from "@/lib/axiom/master-desk-client";

type FleetPayload = {
  status: {
    apiKeyConfigured: boolean;
    banner: { level: "ok" | "warn" | "error"; message: string };
    profileCount: number;
    connectedAccounts: number;
    connectedByPlatform: Record<string, number>;
    disconnectedAlerts: Array<{
      profileId: string;
      tenantSlug: string | null;
      platform: string;
      accountId: string;
      reason: string;
    }>;
    rateLimit: { remaining: number | null; limit: number | null; reset: number | null };
    fundedSocialTenants: number;
    zernioError: string | null;
  };
  queue: Array<{
    id: string;
    shopId: string;
    shopSlug: string;
    caption: string;
    channels: string[];
    displayStatus: string;
    lastError: string;
    createdAt: string;
    retryable: boolean;
    imageUrl?: string | null;
  }>;
};

function bannerClass(level: "ok" | "warn" | "error"): string {
  if (level === "ok") return "border-[#00ffcc]/35 bg-[#031a18]/80 text-[#b8fff4]";
  if (level === "warn") return "border-[#FFE500]/35 bg-[#1a1608]/80 text-[#fff0a8]";
  return "border-[#ff2a3d]/35 bg-[#12080a]/80 text-[#ffb4bc]";
}

function statusChip(status: string): string {
  if (status === "published") return "text-[#00ffcc]";
  if (status === "failed") return "text-[#ff2a3d]";
  if (status === "published_simulation") return "text-[#FFE500]";
  if (status === "pending_approval") return "text-white/70";
  return "text-white/55";
}

export function ZernioSocialFleetPanel({ attached, refreshToken, onRetried }: {
  attached: boolean;
  refreshToken: number;
  onRetried: () => void;
}) {
  const [data, setData] = useState<FleetPayload | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!attached) return;
    const res = await masterDeskFetch("/api/master/zernio-fleet");
    if (!res.ok) {
      setNote(`Fleet ${res.status}`);
      return;
    }
    setData((await res.json()) as FleetPayload);
    setNote("");
  }, [attached]);

  useEffect(() => {
    if (!attached) {
      setData(null);
      return;
    }
    void load();
  }, [attached, load, refreshToken]);

  useVisibleInterval(() => {
    void load();
  }, attached ? 45_000 : null);

  async function retry(postId: string, shopId: string) {
    setBusy(postId);
    const res = await masterDeskFetch("/api/master/zernio-fleet", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "retry", postId, shopId }),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      setNote(body.error || `Retry ${res.status}`);
    } else {
      setData((await res.json()) as FleetPayload);
      onRetried();
      setNote("");
    }
    setBusy(null);
  }

  if (!attached) return null;

  const status = data?.status;
  const queue = data?.queue ?? [];

  return (
    <section
      className="mt-6 rounded-2xl border border-white/10 bg-[#050507]/90 p-5"
      aria-labelledby="zernio-fleet-heading"
    >
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="zernio-fleet-heading" className="font-mono text-xs uppercase tracking-[0.2em] text-[#00f2fe]">
            Zernio Social Fleet
          </h2>
          <p className="mt-1 text-sm text-white/50">Master desk only — does not bypass SOCIAL_PUBLISH_MODE or OUTREACH_MODE.</p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="rounded-lg border border-white/15 px-3 py-1.5 font-mono text-[10px] uppercase tracking-wider text-white/70 hover:border-[#00ffcc]/40"
        >
          Refresh
        </button>
      </div>

      {note ? <p className="mt-3 text-sm text-[#ff2a3d]">{note}</p> : null}

      {status ? (
        <>
          <p className={`mt-4 rounded-xl border px-3 py-2 text-sm ${bannerClass(status.banner.level)}`}>
            {status.banner.message}
          </p>

          <dl className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Profiles" value={String(status.profileCount)} />
            <Stat label="Connected accounts" value={String(status.connectedAccounts)} />
            <Stat label="Funded tenants" value={String(status.fundedSocialTenants)} />
            <Stat
              label="Rate limit remaining"
              value={status.rateLimit.remaining !== null ? String(status.rateLimit.remaining) : "—"}
            />
          </dl>

          <div className="mt-4 flex flex-wrap gap-4 font-mono text-[11px] uppercase tracking-wider text-white/60">
            {(["facebook", "instagram", "googlebusiness"] as const).map((platform) => (
              <span key={platform}>
                <span className="text-[#00ffcc]">{platform}</span>{" "}
                {status.connectedByPlatform[platform] ?? 0}
              </span>
            ))}
          </div>

          {status.disconnectedAlerts.length > 0 ? (
            <ul className="mt-4 space-y-1 rounded-xl border border-[#ff2a3d]/30 bg-[#12080a]/60 p-3 text-xs text-[#ffb4bc]">
              {status.disconnectedAlerts.slice(0, 12).map((row) => (
                <li key={`${row.profileId}-${row.platform}-${row.accountId}`}>
                  {row.tenantSlug ? (
                    <span className="text-[#00ffcc]">{row.tenantSlug}</span>
                  ) : (
                    <span className="text-white/40">{row.profileId.slice(0, 8)}…</span>
                  )}{" "}
                  · {row.platform} · {row.reason}
                </li>
              ))}
            </ul>
          ) : null}
        </>
      ) : (
        <p className="mt-4 text-sm text-white/40">Loading fleet…</p>
      )}

      <div className="mt-6 overflow-x-auto">
        <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-white/45">Cross-tenant post queue</p>
        <table className="mt-2 w-full min-w-[640px] text-left text-xs text-white/75">
          <thead>
            <tr className="border-b border-white/10 font-mono text-[10px] uppercase tracking-wider text-white/40">
              <th className="py-2 pr-3">Proof</th>
              <th className="py-2 pr-3">Tenant</th>
              <th className="py-2 pr-3">Status</th>
              <th className="py-2 pr-3">Caption</th>
              <th className="py-2 pr-3">Error</th>
              <th className="py-2">Action</th>
            </tr>
          </thead>
          <tbody>
            {queue.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-4 text-white/35">
                  No queued posts in the last batch.
                </td>
              </tr>
            ) : (
              queue.map((row) => (
                <tr key={row.id} className="border-b border-white/5 align-top">
                  <td className="py-2 pr-3">
                    {row.imageUrl ? (
                      <img src={row.imageUrl} alt="" className="h-12 w-12 rounded-lg object-cover" />
                    ) : (
                      <span className="text-white/25">—</span>
                    )}
                  </td>
                  <td className="py-2 pr-3 text-[#00ffcc]">{row.shopSlug}</td>
                  <td className={`py-2 pr-3 font-mono uppercase ${statusChip(row.displayStatus)}`}>
                    {row.displayStatus}
                  </td>
                  <td className="max-w-[200px] py-2 pr-3 truncate" title={row.caption}>
                    {row.caption || "—"}
                  </td>
                  <td className="max-w-[180px] py-2 pr-3 truncate text-[#ff2a3d]/90" title={row.lastError}>
                    {row.lastError || "—"}
                  </td>
                  <td className="py-2">
                    {row.retryable ? (
                      <button
                        type="button"
                        disabled={busy === row.id}
                        onClick={() => void retry(row.id, row.shopId)}
                        className="rounded border border-[#00ffcc]/40 px-2 py-1 font-mono text-[10px] uppercase text-[#00ffcc] hover:bg-[#00ffcc]/10 disabled:opacity-40"
                      >
                        {busy === row.id ? "…" : "Retry failed"}
                      </button>
                    ) : (
                      <span className="text-white/25">—</span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-white/10 bg-black/30 px-3 py-2">
      <dt className="font-mono text-[10px] uppercase tracking-wider text-white/40">{label}</dt>
      <dd className="mt-1 text-lg text-white">{value}</dd>
    </div>
  );
}