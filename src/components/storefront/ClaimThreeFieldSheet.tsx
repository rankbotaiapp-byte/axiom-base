"use client";

import { useEffect, useState } from "react";

export type ClaimThreeFieldValues = {
  businessName: string;
  phone: string;
  email: string;
};

type ClaimThreeFieldSheetProps = {
  open: boolean;
  onClose: () => void;
  initial: ClaimThreeFieldValues;
  unlockLabel?: string;
  busy?: boolean;
  error?: string;
  onConfirm: (values: ClaimThreeFieldValues) => void | Promise<void>;
};

function digits(raw: string): string {
  return raw.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "").slice(0, 10);
}

function formatPhone(d: string): string {
  if (d.length > 6) return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
  if (d.length > 3) return `(${d.slice(0, 3)}) ${d.slice(3)}`;
  return d;
}

export function ClaimThreeFieldSheet({
  open,
  onClose,
  initial,
  unlockLabel = "Claim for $1",
  busy = false,
  error = "",
  onConfirm,
}: ClaimThreeFieldSheetProps) {
  const [businessName, setBusinessName] = useState(initial.businessName);
  const [phone, setPhone] = useState(initial.phone);
  const [email, setEmail] = useState(initial.email);
  const [localError, setLocalError] = useState("");

  useEffect(() => {
    if (!open) return;
    setBusinessName(initial.businessName);
    setPhone(initial.phone);
    setEmail(initial.email);
    setLocalError("");
  }, [open, initial.businessName, initial.phone, initial.email]);

  if (!open) return null;

  const submit = () => {
    const name = businessName.trim();
    const cell = digits(phone);
    const mail = email.trim();
    if (!name) {
      setLocalError("Add your business name.");
      return;
    }
    if (cell.length !== 10) {
      setLocalError("Enter a 10-digit mobile number.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(mail)) {
      setLocalError("Enter a valid email.");
      return;
    }
    setLocalError("");
    void onConfirm({ businessName: name, phone: cell, email: mail });
  };

  const err = localError || error;

  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/75 p-4 sm:items-center" role="dialog" aria-modal="true">
      <div className="w-full max-w-md rounded-2xl border border-[#00f2fe]/35 bg-[#050507] p-5 text-white shadow-2xl">
        <hr className="mb-4 hidden" />
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#00f2fe]">$1 unlock</p>
            <h2 className="mt-1 text-lg font-semibold">Confirm your details</h2>
            <p className="mt-1 text-sm text-white/65">These go straight into secure checkout. We text you when it is live.</p>
          </div>
          <button type="button" onClick={onClose} disabled={busy} className="text-white/50 hover:text-white" aria-label="Close">
            ✕
          </button>
        </div>
        <label className="mb-3 block text-sm">
          <span className="mb-1 block text-white/70">Business name</span>
          <input
            value={businessName}
            onChange={(e) => setBusinessName(e.target.value)}
            autoComplete="organization"
            className="w-full rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-white outline-none focus:border-[#00f2fe]"
          />
        </label>
        <label className="mb-3 block text-sm">
          <span className="mb-1 block text-white/70">Mobile phone</span>
          <input
            value={phone}
            onChange={(e) => setPhone(formatPhone(digits(e.target.value)))}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            className="w-full rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-white outline-none focus:border-[#00f2fe]"
          />
        </label>
        <label className="mb-4 block text-sm">
          <span className="mb-1 block text-white/70">Email</span>
          <input
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            type="email"
            autoComplete="email"
            className="w-full rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-white outline-none focus:border-[#00f2fe]"
          />
        </label>
        {err ? <p className="mb-3 text-sm text-[#ff2a3d]">{err}</p> : null}
        <button
          type="button"
          disabled={busy}
          onClick={submit}
          className="w-full rounded-full bg-[#FFE500] py-3 text-sm font-bold text-[#050507] disabled:opacity-60"
        >
          {busy ? "Opening checkout…" : unlockLabel}
        </button>
      </div>
    </div>
  );
}