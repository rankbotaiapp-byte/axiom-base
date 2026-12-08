"use client";

import { useCallback, useEffect, useState } from "react";
import { DEFAULT_PLATFORM_GUARDRAILS, type PlatformGuardrails } from "@/lib/zernio-guards";
import { masterDeskFetch } from "@/lib/axiom/master-desk-client";
import { guideCaptionForTarget } from "@/lib/axiom/master-copilot-guide";

type GuardKey = "allowNewZernioProfiles" | "allowOutboundSocialPublish";

const ROWS: Array<{ key: GuardKey; label: string; hint: string }> = [
  {
    key: "allowNewZernioProfiles",
    label: "New Zernio profiles",
    hint: "Off by default — blocks profile creation during $1 trials and until you opt in.",
  },
  {
    key: "allowOutboundSocialPublish",
    label: "Outbound social publish",
    hint: "Off by default — funded tenants still cannot live-post until this is on.",
  },
];

export function PlatformGuardrailsCard({ attached, guideMode = true }: { attached: boolean; guideMode?: boolean }) {
  const [guardrails, setGuardrails] = useState<PlatformGuardrails>(DEFAULT_PLATFORM_GUARDRAILS);
  const [busyKey, setBusyKey] = useState<GuardKey | null>(null);
  const [note, setNote] = useState("");

  const load = useCallback(async () => {
    const res = await fetch("/api/master/platform-guardrails", { cache: "no-store" });
    if (!res.ok) return;
    const body = (await res.json()) as { guardrails?: PlatformGuardrails };
    if (body.guardrails) setGuardrails(body.guardrails);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function toggle(key: GuardKey, enabled: boolean) {
    if (!attached) {
      setNote("Attach the master key to change Zernio guardrails.");
      return;
    }
    setBusyKey(key);
    setNote("");
    const res = await masterDeskFetch("/api/master/platform-guardrails", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ key, enabled }),
    });
    const body = (await res.json()) as { ok?: boolean; guardrails?: PlatformGuardrails; error?: string };
    setBusyKey(null);
    if (!res.ok || !body.ok || !body.guardrails) {
      setNote(body.error || "Save failed.");
      return;
    }
    setGuardrails(body.guardrails);
    setNote("Saved — Zernio connect + publish respect these toggles immediately.");
  }

  return (
    <section
      data-copilot-target="zernio-guardrails-card"
      className="mb-6 rounded-2xl border border-[#ff2a3d]/25 bg-[#050507]/95 p-3 sm:p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
        <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#ff8a95]">Zernio platform guardrails</p>
        <span className="font-mono text-[9px] uppercase text-white/40">Defaults OFF · cash-settled only</span>
      </div>
      {guideMode && guideCaptionForTarget("zernio-guardrails-card") ? (
        <p className="mt-2 text-xs text-white/45">{guideCaptionForTarget("zernio-guardrails-card")}</p>
      ) : null}
      <ul className="mt-3 flex flex-col gap-2 lg:flex-row lg:flex-wrap lg:gap-2">
        {ROWS.map((row) => {
          const on = guardrails[row.key];
          return (
            <li
              key={row.key}
              className="flex flex-1 min-w-[min(100%,14rem)] items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/40 px-3 py-2"
            >
              <div className="min-w-0">
                <p className="truncate text-xs font-medium text-white/90">{row.label}</p>
              </div>
              <button
                type="button"
                disabled={busyKey === row.key}
                onClick={() => void toggle(row.key, !on)}
                title={row.hint}
                className={`shrink-0 rounded-full border px-3 py-1 font-mono text-[10px] uppercase tracking-[0.12em] transition-colors disabled:opacity-50 ${
                  on
                    ? "border-[#ff2a3d]/60 bg-[#ff2a3d]/15 text-[#ff8a95]"
                    : "border-white/15 bg-white/5 text-white/40"
                }`}
                aria-pressed={on}
              >
                {busyKey === row.key ? "…" : on ? "On" : "Off"}
              </button>
            </li>
          );
        })}
      </ul>
      <div
        data-copilot-target="zernio-max-tenants"
        className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/40 px-3 py-2"
      >
        <div>
          <p className="text-xs font-medium text-white/90">Max funded social tenants</p>
          {guideMode && guideCaptionForTarget("zernio-max-tenants") ? (
            <p className="mt-1 text-[11px] text-white/40">{guideCaptionForTarget("zernio-max-tenants")}</p>
          ) : null}
        </div>
        <span className="font-mono text-lg text-[#FFE500]">{guardrails.maxFundedSocialTenants}</span>
      </div>
      {note ? <p className="mt-2 text-[11px] text-white/45">{note}</p> : null}
    </section>
  );
}