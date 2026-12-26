"use client";

import { useState } from "react";
import { AxiomIntroPlayer } from "@/components/axiom/AxiomIntroPlayer";

export function OutreachIntroLayer({
  businessName,
  leadId,
  autoplayIntro,
}: {
  businessName: string;
  leadId: string;
  autoplayIntro: boolean;
}) {
  const [dismissed, setDismissed] = useState(false);
  if (dismissed) return null;

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-[#050507]/92 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md">
        <AxiomIntroPlayer
          businessName={businessName}
          leadId={leadId}
          autoplayIntro={autoplayIntro}
          onFinished={() => setDismissed(true)}
        />
        <button
          type="button"
          className="mt-4 w-full rounded-xl border border-white/15 py-2.5 text-sm text-white/70 hover:text-white"
          onClick={() => setDismissed(true)}
        >
          Continue to your storefront
        </button>
      </div>
    </div>
  );
}