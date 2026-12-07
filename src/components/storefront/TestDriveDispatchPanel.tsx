"use client";

import { useState, type FormEvent } from "react";
import { CallForwardingSetupCard } from "./CallForwardingSetupCard";

type TestDriveDispatchPanelProps = {
  slug: string;
  businessName: string;
  niche?: string;
  /** Compact sticky bar vs full card layout */
  variant?: "bar" | "card";
};

export function TestDriveDispatchPanel({
  slug,
  businessName,
  niche,
  variant = "bar",
}: TestDriveDispatchPanelProps) {
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const [simulated, setSimulated] = useState(true);
  const [expanded, setExpanded] = useState(variant === "card");

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/t/${encodeURIComponent(slug)}/test-drive`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ phone: phone.trim(), niche }),
      });
      const body = (await res.json()) as {
        ok?: boolean;
        error?: string;
        simulated?: boolean;
        code?: string;
        message_kind?: string;
      };
      if (!res.ok || !body.ok) {
        setError(body.error || "Could not send test text.");
        return;
      }
      setSent(true);
      setSimulated(body.simulated !== false);
      setExpanded(true);
    } catch {
      setError("Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const shellClass =
    variant === "bar"
      ? "border border-[#00f2fe]/25 bg-white/[0.06] backdrop-blur-xl shadow-lg"
      : "rounded-2xl border border-[#00f2fe]/25 bg-white/[0.06] p-5 shadow-lg backdrop-blur-xl";

  const inner = (
    <>
      <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#00f2fe]">15-second preview</p>
      <h2 className="mt-0.5 text-base font-semibold text-white sm:text-lg">
        Test-drive your dispatch line
      </h2>
      {!sent && !expanded && variant === "bar" ? (
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="mt-2 w-full rounded-full bg-[#00f2fe]/15 px-3 py-2 text-sm font-semibold text-[#00f2fe]"
        >
          Try it — text me a sample emergency lead
        </button>
      ) : null}
      {(expanded || variant === "card") && !sent ? (
        <form className={`${variant === "bar" ? "mt-2" : "mt-4"} flex flex-col gap-2 sm:flex-row sm:items-end`} onSubmit={(e) => void onSubmit(e)}>
          <label className="block min-w-0 flex-1 text-sm">
            <span className="mb-1 block text-white/65">Your mobile</span>
            <input
              required
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              data-testid="test-drive-phone"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              className="w-full rounded-xl border border-white/15 bg-[#050507]/80 px-3 py-2.5 outline-none focus:border-[#00f2fe]"
              placeholder="(555) 123-4567"
            />
          </label>
          <button
            type="submit"
            disabled={busy}
            data-testid="test-drive-submit"
            className="shrink-0 rounded-full bg-[#00f2fe] px-4 py-2.5 text-sm font-semibold text-[#050507] disabled:opacity-60"
          >
            {busy ? "Sending…" : "Send test SMS"}
          </button>
        </form>
      ) : null}
      {sent ? (
        <p className="mt-2 rounded-xl border border-[#00ffcc]/30 bg-[#050507]/60 px-3 py-2.5 text-sm text-[#00ffcc]">
          Test SMS {simulated ? "simulated" : "sent"}. Reply <strong>1</strong> or <strong>2</strong> on your phone — no
          billing change.
        </p>
      ) : null}
      {error ? <p className="mt-2 text-sm text-[#ff2a3d]">{error}</p> : null}
      {sent ? <CallForwardingSetupCard slug={slug} businessName={businessName} className="mt-3" /> : null}
    </>
  );

  if (variant === "bar") {
    return (
      <Shell className="pointer-events-none fixed inset-x-0 bottom-0 z-40 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className={`pointer-events-auto mx-auto max-w-lg rounded-2xl p-3 ${shellClass}`}>{inner}</div>
      </Shell>
    );
  }

  return (
    <Shell
      className={`mx-auto max-w-lg px-4 py-4 ${shellClass}`}
      data-testid="test-drive-dispatch-panel"
    >
      {inner}
    </Shell>
  );
}

function Shell(props: {
  className?: string;
  children: import("react").ReactNode;
  "data-testid"?: string;
}) {
  return (
    <div className={props.className} data-testid={props["data-testid"]}>
      {props.children}
    </div>
  );
}