"use client";

import { useState, type ReactNode } from "react";

export function TenantAdminGate({ slug, children }: { slug: string; children?: ReactNode }) {
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [resetCode, setResetCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [mode, setMode] = useState<"login" | "reset">("login");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [unlocked, setUnlocked] = useState(false);

  async function login(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/tenant/admin/session", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ slug, password }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error || "Login failed.");
      setUnlocked(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed.");
    } finally {
      setBusy(false);
    }
  }

  async function sendReset() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/tenant/admin/password-reset", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "send", slug }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error || "Could not send code.");
      setSent(true);
      setMode("reset");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send code.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmReset(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/tenant/admin/password-reset", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "confirm", slug, code: resetCode, password: newPassword }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error || "Reset failed.");
      setUnlocked(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Reset failed.");
    } finally {
      setBusy(false);
    }
  }

  if (unlocked && children) return <>{children}</>;

  return (
    <main className="axiom-tenant-admin-gate grid min-h-dvh place-items-center bg-[#050507] px-4 text-white">
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-white/[0.03] p-6 shadow-[0_0_60px_rgba(0,242,254,0.08)]">
        <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#00f2fe]">Axiom shop desk</p>
        <h1 className="mt-2 text-xl font-semibold">Enter your 4-digit PIN</h1>
        <p className="mt-2 text-sm text-white/60">Protected owner area for {slug}. Reloading this page asks again.</p>

        {mode === "login" ? (
          <form className="mt-6 grid gap-4" onSubmit={login}>
            <label className="grid gap-2 text-sm">
              <span className="text-white/70">PIN</span>
              <PasswordField
                value={password}
                onChange={setPassword}
                show={show}
                onToggle={() => setShow((v) => !v)}
              />
            </label>
            {error ? <p className="text-sm text-[#ff8a95]">{error}</p> : null}
            <button
              type="submit"
              disabled={busy}
              className="rounded-full bg-[#FFE500] px-4 py-3 text-sm font-extrabold text-black disabled:opacity-60"
            >
              {busy ? "Checking…" : "Unlock desk"}
            </button>
            <button
              type="button"
              className="text-sm text-[#00f2fe] underline-offset-2 hover:underline"
              onClick={() => void sendReset()}
              disabled={busy}
            >
              Text me a one-time reset code
            </button>
          </form>
        ) : (
          <form className="mt-6 grid gap-4" onSubmit={confirmReset}>
            {sent ? (
              <p className="text-sm text-white/70">Check your phone for a 6-digit code.</p>
            ) : null}
            <label className="grid gap-2 text-sm">
              <span className="text-white/70">Reset code</span>
              <input
                inputMode="numeric"
                autoComplete="one-time-code"
                value={resetCode}
                onChange={(e) => setResetCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                className="rounded-xl border border-white/15 bg-black/40 px-3 py-2.5 font-mono tracking-[0.3em]"
              />
            </label>
            <label className="grid gap-2 text-sm">
              <span className="text-white/70">New 4-digit PIN</span>
              <PasswordField
                value={newPassword}
                onChange={setNewPassword}
                show={show}
                onToggle={() => setShow((v) => !v)}
              />
            </label>
            {error ? <p className="text-sm text-[#ff8a95]">{error}</p> : null}
            <button
              type="submit"
              disabled={busy}
              className="rounded-full bg-[#FFE500] px-4 py-3 text-sm font-extrabold text-black disabled:opacity-60"
            >
              {busy ? "Saving…" : "Set PIN & enter"}
            </button>
            <button type="button" className="text-sm text-white/50" onClick={() => setMode("login")}>
              Back to login
            </button>
          </form>
        )}
      </div>
    </main>
  );
}

function PasswordField({
  value,
  onChange,
  show,
  onToggle,
}: {
  value: string;
  onChange: (v: string) => void;
  show: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex gap-2">
      <input
        type={show ? "text" : "password"}
        inputMode="numeric"
        autoComplete={show ? "off" : "one-time-code"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="min-w-0 flex-1 rounded-xl border border-white/15 bg-black/40 px-3 py-2.5"
      />
      <button
        type="button"
        onClick={onToggle}
        className="rounded-xl border border-white/15 px-3 text-xs font-semibold text-white/80"
      >
        {show ? "Hide" : "Show"}
      </button>
    </div>
  );
}
