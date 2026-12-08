"use client";

import { useState } from "react";
import { masterDeskFetch } from "@/lib/axiom/master-desk-client";
import { MASTER_COPILOT_CHIPS, type ProposedCopilotAction } from "@/lib/axiom/master-copilot";

type Turn = {
  question: string;
  briefing: string;
  facts?: unknown;
  proposedAction?: ProposedCopilotAction | null;
  actionResult?: unknown;
  usedLlm?: boolean;
};

export function MasterCommandConsole({ attached }: { attached: boolean }) {
  const [draft, setDraft] = useState("Morning Briefing");
  const [turn, setTurn] = useState<Turn | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  async function ask(question: string, extra?: Record<string, unknown>) {
    if (!attached || busy) return;
    const q = question.trim();
    if (!q && !extra?.confirmed) return;
    setBusy(true);
    setNote("");
    try {
      const res = await masterDeskFetch("/api/master/copilot", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ question: q, ...extra }),
        signal: AbortSignal.timeout(55_000),
      });
      if (!res.ok) {
        setNote(`Copilot ${res.status}`);
        return;
      }
      setTurn((await res.json()) as Turn);
    } catch {
      setNote("Copilot timed out or the desk is offline.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section data-copilot-target="master-command-console" className="mt-4 rounded-2xl border border-[#00ffcc]/25 bg-[#050507] p-5">
      <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#00ffcc]">Master autopilot command console</p>
      <h2 className="mt-1 text-lg font-semibold text-white">Ask in plain English. Numbers come from live tables.</h2>
      {!attached ? (
        <p className="mt-3 text-sm text-white/50">Attach the master session to brief the desk.</p>
      ) : (
        <>
          <div className="mt-3 flex flex-wrap gap-2">
            {MASTER_COPILOT_CHIPS.map((chip) => (
              <button
                key={chip.id}
                type="button"
                disabled={busy}
                onClick={() => {
                  setDraft(chip.prompt);
                  void ask(chip.prompt);
                }}
                className="rounded-full border border-[#FFE500]/40 px-3 py-1 font-mono text-[10px] uppercase tracking-[0.12em] text-[#FFE500] disabled:opacity-40"
              >
                {chip.label}
              </button>
            ))}
          </div>
          <form
            className="mt-4 flex flex-col gap-2 sm:flex-row"
            onSubmit={(event) => {
              event.preventDefault();
              void ask(draft);
            }}
          >
            <input
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="e.g. Inspect Accurate Plumbing in Medford"
              className="min-h-11 flex-1 rounded-md border border-white/15 bg-black/40 px-3 text-sm text-white placeholder:text-white/30"
            />
            <button
              type="submit"
              disabled={busy || !draft.trim()}
              className="rounded-lg border border-[#00ffcc]/50 px-4 py-2 font-mono text-[10px] uppercase tracking-[0.14em] text-[#00ffcc] disabled:opacity-40"
            >
              {busy ? "Querying…" : "Ask"}
            </button>
          </form>
          {turn ? (
            <div className="mt-4 rounded-xl border border-white/10 bg-white/[0.03] p-4">
              <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-white/45">
                {turn.usedLlm ? "Grok briefing · grounded" : "Structured briefing · live SQL"}
              </p>
              <pre className="mt-2 max-h-[28rem] overflow-auto whitespace-pre-wrap font-sans text-sm leading-relaxed text-white/80">
                {turn.briefing}
              </pre>
              {turn.proposedAction ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void ask(turn.question, {
                      confirmed: true,
                      confirmAction: turn.proposedAction,
                    })
                  }
                  className="mt-3 rounded-full border border-[#ff2a3d]/50 px-4 py-2 font-mono text-[10px] uppercase tracking-[0.14em] text-[#ff2a3d]"
                >
                  Confirm: {turn.proposedAction.label}
                </button>
              ) : null}
            </div>
          ) : null}
          {note ? <p className="mt-2 text-xs text-[#FFE500]">{note}</p> : null}
        </>
      )}
    </section>
  );
}
