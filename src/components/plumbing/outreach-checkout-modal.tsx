"use client";

import { useCallback, useState } from "react";
import { ClaimThreeFieldSheet, type ClaimThreeFieldValues } from "@/components/storefront/ClaimThreeFieldSheet";
import type { OutreachTenant } from "@/lib/axiom/plumber-outreach";

function formatPhoneDisplay(raw: string): string {
  const d = raw.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "").slice(0, 10);
  if (d.length === 10) return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
  return raw;
}

export function OutreachCheckoutModal({
  isOpen,
  onClose,
  tenant,
  unlockLabel = "Claim for $1",
}: {
  isOpen: boolean;
  onClose: () => void;
  tenant?: OutreachTenant;
  unlockLabel?: string;
}) {
  const desk = tenant ?? { slug: "", business: "", city: "", county: "", state: "", zip: "", address: "", owner: "", email: "", phone: "", reviewScore: 0, reviewCount: 0, live: false, known: false };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const initial: ClaimThreeFieldValues = {
    businessName: desk.business || desk.slug,
    phone: formatPhoneDisplay(desk.phone || ""),
    email: desk.email || "",
  };

  const onConfirm = useCallback(
    async (values: ClaimThreeFieldValues) => {
      setBusy(true);
      setError("");
      try {
        const response = await fetch("/api/stripe/checkout", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            shopSlug: desk.slug,
            planId: "unlock",
            businessName: values.businessName,
            niche: "plumbing",
            phone: values.phone,
            email: values.email,
            city: desk.city || desk.county,
            leadId: desk.slug,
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
    },
    [desk],
  );

  return (
    <ClaimThreeFieldSheet
      open={isOpen}
      onClose={onClose}
      initial={initial}
      unlockLabel={unlockLabel}
      busy={busy}
      error={error}
      onConfirm={onConfirm}
    />
  );
}

export default OutreachCheckoutModal;