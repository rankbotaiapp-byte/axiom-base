"use client";

import Link from "next/link";
import { use, useCallback, useState } from "react";
import { AXIOM_HUD_CYAN } from "@/lib/axiom/visual-design";
import { GEAR_GUARDIAN_FEE_PERCENT } from "@/lib/axiom/merchant-pricing";

export default function QuickChargePage({ params }: { params: Promise<{ shopSlug: string }> }) {
  const shopSlug = use(params).shopSlug || "";
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("Completed job");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [sendSms, setSendSms] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checkoutUrl, setCheckoutUrl] = useState<string | null>(null);

  const submit = useCallback(
    async (mode: "charge" | "sms") => {
      setBusy(true);
      setError(null);
      setCheckoutUrl(null);
      try {
        const dollars = Number.parseFloat(amount);
        if (!Number.isFinite(dollars) || dollars <= 0) throw new Error("Enter a valid amount.");
        const res = await fetch("/api/stripe/field-charge", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            shopSlug,
            amountDollars: dollars,
            description,
            customerPhone: customerPhone.trim() || undefined,
            customerName: customerName.trim() || undefined,
            sendSms: mode === "sms" ? true : sendSms,
            origin: window.location.origin,
          }),
        });
        const json = (await res.json()) as { ok?: boolean; error?: string; checkoutUrl?: string };
        if (!res.ok || !json.ok || !json.checkoutUrl) throw new Error(json.error || "Charge failed.");
        setCheckoutUrl(json.checkoutUrl);
        if (mode === "charge") {
          window.location.href = json.checkoutUrl;
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Charge failed.");
      } finally {
        setBusy(false);
      }
    },
    [amount, customerName, customerPhone, description, sendSms, shopSlug],
  );

  return (
    <main className="min-h-dvh bg-[#050507] px-4 py-8 text-white">
      <div className="mx-auto max-w-md">
        <Link
          href={`/${shopSlug}/admin`}
          className="text-sm text-white/50 underline-offset-2 hover:text-white hover:underline"
        >
          ← Back to desk
        </Link>
        <p className="mt-6 font-mono text-[10px] uppercase tracking-[0.2em]" style={{ color: AXIOM_HUD_CYAN }}>
          Tap to pay · Quick charge
        </p>
        <h1 className="mt-2 font-display text-3xl">Collect on this phone</h1>
        <p className="mt-2 text-sm text-white/55">
          Stripe Checkout on your connected account. Platform fee {GEAR_GUARDIAN_FEE_PERCENT}% via{" "}
          <code className="text-white/70">application_fee_amount</code>.
        </p>

        <form
          className="mt-8 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submit("charge");
          }}
        >
          <label className="block text-sm">
            Amount (USD)
            <input
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0.5"
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="mt-1 w-full rounded-xl border border-white/15 bg-black/40 px-4 py-3 text-lg font-semibold"
              placeholder="150.00"
            />
          </label>
          <label className="block text-sm">
            What for?
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={200}
              className="mt-1 w-full rounded-xl border border-white/15 bg-black/40 px-4 py-3"
            />
          </label>
          <label className="block text-sm">
            Customer name (optional)
            <input
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              autoComplete="name"
              className="mt-1 w-full rounded-xl border border-white/15 bg-black/40 px-4 py-3"
            />
          </label>
          <label className="block text-sm">
            Customer mobile (for SMS pay link)
            <input
              type="tel"
              value={customerPhone}
              onChange={(e) => setCustomerPhone(e.target.value)}
              autoComplete="tel"
              className="mt-1 w-full rounded-xl border border-white/15 bg-black/40 px-4 py-3"
              placeholder="5035551212"
            />
          </label>
          <label className="flex items-center gap-2 text-sm text-white/70">
            <input type="checkbox" checked={sendSms} onChange={(e) => setSendSms(e.target.checked)} />
            Also text pay link when charging on this device
          </label>

          {error ? <p className="text-sm text-rose-300">{error}</p> : null}
          {checkoutUrl && !busy ? (
            <p className="break-all text-xs text-[#00ffcc]">Link ready: {checkoutUrl}</p>
          ) : null}

          <button
            type="submit"
            disabled={busy}
            className="flex min-h-12 w-full items-center justify-center rounded-full text-sm font-semibold text-[#030712] disabled:opacity-50"
            style={{ background: AXIOM_HUD_CYAN }}
          >
            {busy ? "Opening Stripe…" : "Charge on this phone"}
          </button>
          <button
            type="button"
            disabled={busy || !customerPhone.trim()}
            onClick={() => void submit("sms")}
            className="flex min-h-12 w-full items-center justify-center rounded-full border border-white/20 text-sm font-semibold text-white/90 disabled:opacity-40"
          >
            {busy ? "Sending…" : "SMS payment link only"}
          </button>
        </form>
      </div>
    </main>
  );
}