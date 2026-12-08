"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AUTOPILOT_SWITCH_META,
  type AutopilotSwitchKey,
  type AutopilotSwitches,
  DEFAULT_AUTOPILOT_SWITCHES,
} from "@/lib/axiom/autopilot-switches";
import { invalidateAutopilotSwitchesCache } from "@/hooks/use-autopilot-switches";
import { masterDeskFetch } from "@/lib/axiom/master-desk-client";
import { guideCaptionForSwitch, guideCaptionForTarget } from "@/lib/axiom/master-copilot-guide";

export function AutopilotSwitchesCard({ attached, guideMode = true }: { attached: boolean; guideMode?: boolean }) {
  const [switches, setSwitches] = useState<AutopilotSwitches>(DEFAULT_AUTOPILOT_SWITCHES);
  const [busyKey, setBusyKey] = useState<AutopilotSwitchKey | null>(null);
  const [note, setNote] = useState("");

  const load = useCallback(async () => {
    const res = await fetch("/api/master/switches", { cache: "no-store" });
    if (!res.ok) return;
    const body = (await res.json()) as { switches?: AutopilotSwitches };
    if (body.switches) setSwitches(body.switches);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function toggle(key: AutopilotSwitchKey, enabled: boolean) {
    if (!attached) {
      setNote("Attach the master key to change switches.");
      return;
    }
    setBusyKey(key);
    setNote("");
    const res = await masterDeskFetch("/api/master/switches", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ key, enabled }),
    });
    const body = (await res.json()) as { ok?: boolean; switches?: AutopilotSwitches; error?: string };
    setBusyKey(null);
    if (!res.ok || !body.ok || !body.switches) {
      setNote(body.error || "Save failed.");
      return;
    }
    setSwitches(body.switches);
    invalidateAutopilotSwitchesCache();
    setNote("Saved — concierge & studio respect this immediately.");
  }

  return (
    <section
      data-copilot-target="autopilot-switches-card"
      className="mb-6 rounded-2xl border border-[#00f2fe]/20 bg-[#050507]/95 p-3 sm:p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
        <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#00f2fe]">Autopilot switches</p>
        {!attached ? (
          <span className="font-mono text-[9px] uppercase text-amber-400/90">View only — attach to edit</span>
        ) : null}
      </div>
      {guideMode && guideCaptionForTarget("autopilot-switches-card") ? (
        <p className="mt-2 text-xs text-white/45">{guideCaptionForTarget("autopilot-switches-card")}</p>
      ) : null}
      <ul className="mt-3 flex flex-col gap-2 lg:flex-row lg:flex-wrap lg:gap-2">
        {AUTOPILOT_SWITCH_META.map((row) => {
          const on = switches[row.key];
          return (
            <li
              key={row.key}
              data-copilot-target={`autopilot-switch-${row.key}`}
              className="flex flex-1 min-w-[min(100%,14rem)] flex-col gap-1 rounded-xl border border-white/10 bg-black/40 px-3 py-2"
            >
              <div className="flex items-center justify-between gap-2">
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
                    ? "border-[#00f2fe]/60 bg-[#00f2fe]/15 text-[#00f2fe]"
                    : "border-white/15 bg-white/5 text-white/40"
                }`}
                aria-pressed={on}
              >
                {busyKey === row.key ? "…" : on ? "On" : "Off"}
              </button>
              </div>
              {guideMode ? (
                <p className="text-[11px] leading-snug text-white/40">{guideCaptionForSwitch(row.key)}</p>
              ) : null}
            </li>
          );
        })}
      </ul>
      {note ? <p className="mt-2 text-[11px] text-white/45">{note}</p> : null}
    </section>
  );
}