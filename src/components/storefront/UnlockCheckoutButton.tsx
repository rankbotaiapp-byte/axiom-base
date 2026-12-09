"use client";

import { useState } from "react";
import { ClaimThreeFieldSheet, type ClaimThreeFieldValues } from "./ClaimThreeFieldSheet";

type UnlockCheckoutButtonProps = {
  slug: string;
  businessName: string;
  niche?: string;
  phone?: string;
  email?: string;
  city?: string;
  leadId?: string;
  className?: string;
  unlockLabel?: string;
};

export function UnlockCheckoutButton({
  slug,
  businessName,
  niche,
  phone,
  email,
  city,
  leadId,
  className,
  unlockLabel = "Unlock for $1",
}: UnlockCheckoutButtonProps) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);

  const initial: ClaimThreeFieldValues = {
    businessName,
    phone: phone?.replace(/\D/g, "").length === 10 ? phone : phone || "",
    email: email || "",
  };

  async function startCheckout(values: ClaimThreeFieldValues) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/stripe/checkout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          shopSlug: slug,
          planId: "unlock",
          businessName: values.businessName,
          niche,
          phone: values.phone,
          email: values.email,
          city,
          leadId: leadId || slug,
          origin: window.location.origin,
          unlockPlan: "monthly",
        }),
      });
      const json = (await response.json()) as { url?: string; signInUrl?: string; error?: string };
      if (response.status === 401 && json.signInUrl) {
        window.location.assign(json.signInUrl);
        return;
      }
      if (!response.ok || !json.url) throw new Error(json.error || "Checkout did not open.");
      window.location.assign(json.url);
    } catch (err) {
      setBusy(false);
      setError(err instanceof Error ? err.message : "Checkout did not open.");
    }
  }

  return (
  <>
      <span className="inline-flex flex-col items-stretch">
        <button
          type="button"
          onClick={() => setSheetOpen(true)}
          disabled={busy}
          className={className ?? "rounded-full bg-[#00f2fe] px-3 py-2 text-sm font-semibold text-[#050507] disabled:opacity-60"}
        >
          {busy ? "Opening checkout…" : unlockLabel}
        </button>
      </span>
      <ClaimThreeFieldSheet
        open={sheetOpen}
        onClose={() => {
          if (!busy) setSheetOpen(false);
        }}
        initial={initial}
        unlockLabel={unlockLabel}
        busy={busy}
        error={error}
        onConfirm={startCheckout}
      />
  </>
  );
}
