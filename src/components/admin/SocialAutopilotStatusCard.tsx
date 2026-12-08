"use client";

import { useEffect, useState } from "react";

type SocialStatus = {
  locked: boolean;
  status: string;
  message: string;
  postsUsed?: number;
  postQuota?: number;
};

export function SocialAutopilotStatusCard({ shopSlug }: { shopSlug: string }) {
  const [status, setStatus] = useState<SocialStatus | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetch(`/api/tenant/social-autopilot?slug=${encodeURIComponent(shopSlug)}`, { cache: "no-store" })
      .then(async (res) => (res.ok ? ((await res.json()) as SocialStatus & { ok?: boolean }) : null))
      .then((body) => {
        if (cancelled || !body) return;
        setStatus({
          locked: body.locked,
          status: body.status,
          message: body.message,
          postsUsed: body.postsUsed,
          postQuota: body.postQuota,
        });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [shopSlug]);

  if (!status) return null;

  const locked = status.locked;
  const tone = locked
    ? status.status === "past_due"
      ? "border-[#ff2a3d]/40 text-[#ff8a95]"
      : "border-amber-400/35 text-amber-200"
    : "border-emerald-400/35 text-emerald-300";

  return (
    <section className="rounded-2xl border border-[#00f2fe]/20 bg-[#030712]/70 p-5 backdrop-blur-xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-zinc-400">Social Autopilot</p>
          <h2 className="mt-1 font-display text-xl text-white">Zernio publishing</h2>
        </div>
        <span className={`rounded-full border px-3 py-1 font-mono text-[10px] uppercase tracking-[0.14em] ${tone}`}>
          {locked ? (status.status === "trial_locked" ? "Trial locked" : status.status.replace(/_/g, " ")) : "Funded"}
        </span>
      </div>
      <p className="mt-3 text-sm text-zinc-400">{status.message}</p>
      {typeof status.postsUsed === "number" && typeof status.postQuota === "number" ? (
        <p className="mt-2 font-mono text-[11px] text-zinc-500">
          Posts this cycle: {status.postsUsed}/{status.postQuota}
        </p>
      ) : null}
    </section>
  );
}