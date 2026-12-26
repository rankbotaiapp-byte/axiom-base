"use client";

import { useState } from "react";

export function TenantAdminPasswordSetup({
  slug,
  onSaved,
}: {
  slug: string;
  onSaved?: () => void;
}) {
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/tenant/admin/password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ slug, password }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error || "Could not save password.");
      setDone(true);
      onSaved?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save password.");
    } finally {
      setBusy(false);
    }
  }

  if (done) return null;

  return (
    <section className="rounded-2xl border border-[#FFE500]/35 bg-[#FFE500]/[0.06] p-4 sm:p-5">
      <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#FFE500]">Welcome</p>
      <h2 className="mt-1 text-lg font-semibold text-white">Create your 4-digit PIN</h2>
      <p className="mt-1 text-sm text-white/65">
        You&apos;ll enter this PIN every time you open the shop desk. We texted your live links — this PIN is separate.
      </p>
      <form className="mt-4 grid gap-3 sm:max-w-md" onSubmit={submit}>
        <label className="grid gap-1.5 text-sm">
          <span className="text-white/75">4-digit PIN</span>
          <div className="flex gap-2">
            <input
              type={show ? "text" : "password"}
              inputMode="numeric"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value.replace(/\D/g, "").slice(0, 4))}
              minLength={4}
              maxLength={4}
              className="min-w-0 flex-1 rounded-xl border border-white/15 bg-black/40 px-3 py-2.5"
            />
            <button
              type="button"
              onClick={() => setShow((v) => !v)}
              className="rounded-xl border border-white/15 px-3 text-xs font-semibold text-white/80"
            >
              {show ? "Hide" : "Show"}
            </button>
          </div>
        </label>
        {error ? <p className="text-sm text-[#ff8a95]">{error}</p> : null}
        <button
          type="submit"
          disabled={busy || !/^\d{4}$/.test(password)}
          className="w-full rounded-full bg-[#FFE500] px-4 py-3 text-sm font-extrabold text-black disabled:opacity-50 sm:w-auto"
        >
          {busy ? "Saving…" : "Save PIN"}
        </button>
      </form>
    </section>
  );
}