"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { MASTER_KEY_MIN } from "@/lib/axiom/master-owner";
import {
  beginMasterSessionClaimOnce,
  captureMasterUrlKeyOnce,
  capturedMasterUrlKeySource,
} from "@/lib/axiom/master-session-url";

async function claimMasterGateSession(key: string, unlock: boolean): Promise<void> {
  const res = await fetch("/api/master/session", {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ key, unlock }),
    cache: "no-store",
  });
  const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
  if (res.status === 401) {
    throw new Error(body.error || "That key does not open the desk.");
  }
  if (!res.ok || body.ok !== true) {
    throw new Error(body.error || "The desk is offline.");
  }
  window.location.assign("/master");
}

export function MasterGateScreen() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const attemptedUrlRef = useRef(false);

  const submitKey = useCallback(async (password: string, unlock = false) => {
    const trimmed = password.trim();
    if (trimmed.length < MASTER_KEY_MIN) {
      setError(`Master key must be at least ${MASTER_KEY_MIN} characters.`);
      return;
    }
    setBusy(true);
    setError("");
    try {
      await claimMasterGateSession(trimmed, unlock);
    } catch (err) {
      setBusy(false);
      const message = err instanceof Error ? err.message : "That key does not open the desk.";
      setError(message);
    }
  }, []);

  useEffect(() => {
    if (attemptedUrlRef.current) return;
    const key = (captureMasterUrlKeyOnce() ?? "").trim();
    if (!key.length) return;
    attemptedUrlRef.current = true;
    const unlock = capturedMasterUrlKeySource() === "unlock";
    if (key.length >= MASTER_KEY_MIN && beginMasterSessionClaimOnce()) {
      void submitKey(key, unlock);
    }
  }, [submitKey]);

  return (
    <div
      data-testid="master-gate"
      className="axiom-master-gate relative flex min-h-dvh items-center justify-center bg-[#050507] px-4 text-white"
    >
      <GateFrame />
      <div className="relative z-10 w-full max-w-md rounded-2xl border border-[#00ffcc]/45 bg-black/60 p-8 shadow-[0_0_48px_rgba(0,255,204,0.12)] backdrop-blur-xl">
        <p className="font-mono text-[10px] uppercase tracking-[0.38em] text-[#00ffcc]">Axiom</p>
        <h1 className="mt-3 font-mono text-lg uppercase tracking-[0.22em] text-white">// Master Gate</h1>
        <p className="mt-3 text-sm text-white/55">
          Enter your server master key. Nothing renders on this desk until the session is verified.
        </p>
        <form
          className="mt-8 grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            const password = String(data.get("password") ?? "");
            void submitKey(password);
          }}
        >
          <label className="sr-only" htmlFor="axiom-master-username">
            Username
          </label>
          <input type="text" name="username" value="axiom-master" autoComplete="username" readOnly className="sr-only" tabIndex={-1} />
          <label className="grid gap-2" htmlFor="axiom-master-password">
            <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#00ffcc]/80">Master key</span>
            <input
              id="axiom-master-password"
              type="password"
              name="password"
              autoComplete="current-password"
              placeholder="Enter Master Key"
              required
              disabled={busy}
              className="min-h-11 rounded-lg border border-[#00ffcc]/35 bg-[#050507] px-3 text-sm text-white placeholder:text-white/35 focus:border-[#00ffcc] focus:outline-none focus:ring-1 focus:ring-[#00ffcc]/40 disabled:opacity-50"
            />
          </label>
          {error ? (
            <p className="font-mono text-sm text-[#ff2a3d]" role="alert">
              {error}
            </p>
          ) : null}
          <button
            type="submit"
            disabled={busy}
            className="mt-1 min-h-11 rounded-lg border border-[#FFE500]/55 bg-[#FFE500] px-4 font-mono text-[11px] uppercase tracking-[0.18em] text-[#050507] transition hover:bg-[#ffe94d] disabled:opacity-50"
          >
            {busy ? "Opening desk…" : "Unlock desk"}
          </button>
        </form>
      </div>
    </div>
  );
}

function GateFrame() {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden opacity-40" aria-hidden>
      <div className="absolute left-8 top-8 h-10 w-10 border-l border-t border-[#00ffcc]/30" />
      <div className="absolute bottom-8 right-8 h-10 w-10 border-b border-r border-[#00ffcc]/30" />
    </div>
  );
}