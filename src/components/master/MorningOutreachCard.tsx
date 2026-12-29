"use client";

import { useCallback, useEffect, useState } from "react";
import { masterDeskFetch } from "@/lib/axiom/master-desk-client";

type Snapshot = {
  batchDate: string;
  simulation: boolean;
  emailReady: number;
  smsReady: number;
  skipped: number;
  smsCopyBlock: string;
};

export function MorningOutreachCard() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState("");

  const refresh = useCallback(async () => {
    const res = await masterDeskFetch("/api/master/morning-outreach");
    if (!res.ok) {
      setNote("Could not load today's outreach batch.");
      return;
    }
    const body = (await res.json()) as Snapshot & { ok?: boolean };
    setSnapshot({
      batchDate: body.batchDate,
      simulation: body.simulation,
      emailReady: body.emailReady ?? 0,
      smsReady: body.smsReady ?? 0,
      skipped: body.skipped ?? 0,
      smsCopyBlock: body.smsCopyBlock ?? "",
    });
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function runAction(action: "refresh_batch" | "send_email" | "send_sms") {
    setBusy(action);
    setNote("");
    try {
      const res = await masterDeskFetch("/api/master/morning-outreach", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const body = (await res.json()) as {
        error?: string;
        snapshot?: Snapshot;
        sent?: number;
        failed?: number;
        skipped?: number;
        manualOnly?: number;
        simulation?: boolean;
      };
      if (!res.ok) {
        setNote(body.error || "Action failed.");
        return;
      }
      if (body.snapshot) setSnapshot(body.snapshot);
      if (action === "refresh_batch") {
        setNote("Batch refreshed for today.");
      } else if (action === "send_email") {
        setNote(
          body.simulation
            ? `Simulation: ${body.sent ?? 0} emails logged (no Resend calls).`
            : `Email batch: ${body.sent ?? 0} sent, ${body.failed ?? 0} failed.`,
        );
      } else {
        setNote(
          body.simulation
            ? `Simulation: ${body.sent ?? 0} SMS logged. ${body.manualOnly ?? 0} need manual copy (no opt-in).`
            : `SMS: ${body.sent ?? 0} sent via Twilio. ${body.manualOnly ?? 0} copy-only (cold).`,
        );
      }
    } finally {
      setBusy(null);
    }
  }

  async function copySmsBlock() {
    const text = snapshot?.smsCopyBlock?.trim() || "";
    if (!text) {
      setNote("No SMS copy in today's batch.");
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      setNote("SMS scripts copied — paste from your phone for cold texts.");
    } catch {
      setNote("Could not copy to clipboard.");
    }
  }

  const emailN = snapshot?.emailReady ?? 0;
  const smsN = snapshot?.smsReady ?? 0;
  const disabled = busy !== null;

  return (
    <section className="mb-8 rounded-2xl border border-[#00ffcc]/35 bg-[#050507]/90 p-4 sm:p-5 shadow-[0_0_40px_rgba(0,255,204,0.08)]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#00ffcc]">Morning outreach</p>
          <h2 className="mt-1 text-lg font-semibold text-white">Open. Click send. Done.</h2>
          <p className="mt-1 text-sm text-white/55">
            Batch date {snapshot?.batchDate ?? "—"}
            {snapshot?.simulation ? " · FAKE TEST mode (no live sends)" : " · LIVE sends enabled"}
          </p>
        </div>
        <button
          type="button"
          disabled={disabled}
          onClick={() => void runAction("refresh_batch")}
          className="text-xs font-semibold text-[#00ffcc] underline-offset-2 hover:underline disabled:opacity-40"
        >
          Refresh batch now
        </button>
      </div>

      {note ? <p className="mt-3 text-sm text-[#FFE500]/90">{note}</p> : null}

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <button
          type="button"
          disabled={disabled || emailN < 1}
          onClick={() => void runAction("send_email")}
          className="rounded-xl border border-[#00ffcc]/50 bg-[#00ffcc]/10 px-4 py-4 text-left font-semibold text-white transition hover:bg-[#00ffcc]/20 disabled:opacity-40"
        >
          Send Email Batch ({emailN})
          <span className="mt-1 block text-xs font-normal text-white/50">One Resend per lead · throttled</span>
        </button>
        <button
          type="button"
          disabled={disabled || smsN < 1}
          onClick={() => void runAction("send_sms")}
          className="rounded-xl border border-[#FFE500]/45 bg-[#FFE500]/10 px-4 py-4 text-left font-semibold text-white transition hover:bg-[#FFE500]/15 disabled:opacity-40"
        >
          Send SMS Batch ({smsN})
          <span className="mt-1 block text-xs font-normal text-white/50">Twilio only when opted-in</span>
        </button>
      </div>

      <button
        type="button"
        disabled={disabled || !snapshot?.smsCopyBlock}
        onClick={() => void copySmsBlock()}
        className="mt-3 w-full rounded-lg border border-white/15 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-white/80 hover:border-[#00ffcc]/40 disabled:opacity-40"
      >
        Copy cold SMS scripts
      </button>

      {snapshot && snapshot.skipped > 0 ? (
        <p className="mt-2 text-[11px] text-white/40">{snapshot.skipped} leads skipped (opt-out, cap, or no channel).</p>
      ) : null}
    </section>
  );
}