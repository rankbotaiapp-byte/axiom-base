"use client";

import { useState } from "react";
import { UnlockCheckoutButton } from "./UnlockCheckoutButton";
import { TestDriveDispatchPanel } from "./TestDriveDispatchPanel";
import { CallForwardingSetupCard } from "./CallForwardingSetupCard";

type UnlockTrialSetupDrawerProps = {
  slug: string;
  businessName: string;
  niche?: string;
  phone?: string;
  email?: string;
  city?: string;
  unlockLabel?: string;
  className?: string;
};

/** $1 unlock + test-drive + zero-porting forwarding in one owner checklist. */
export function UnlockTrialSetupDrawer({
  slug,
  businessName,
  niche,
  phone,
  email,
  city,
  unlockLabel = "Unlock for $1",
  className,
}: UnlockTrialSetupDrawerProps) {
  const [open, setOpen] = useState(false);

  return (
  <div className={className}>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded-full bg-[#00f2fe] px-3 py-2 text-sm font-semibold text-[#050507]"
      >
        {unlockLabel}
      </button>
      {open ? (
        <div className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center">
          <button
            type="button"
            aria-label="Close setup"
            className="absolute inset-0 bg-black/70"
            onClick={() => setOpen(false)}
          />
          <div className="relative z-10 max-h-[92dvh] w-full overflow-y-auto rounded-t-2xl border border-white/10 bg-[#0B0D12] p-4 shadow-2xl sm:max-w-md sm:rounded-2xl">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#00f2fe]">$1 trial setup</p>
            <h2 className="mt-1 text-lg font-semibold text-white">Arm dispatch before checkout</h2>
            <p className="mt-1 text-sm text-white/65">
              Test-drive the line, set missed-call forwarding, then unlock — billing only starts on real homeowner
              leads.
            </p>
            <div className="mt-4 space-y-4">
              <TestDriveDispatchPanel slug={slug} businessName={businessName} niche={niche} variant="card" />
              <CallForwardingSetupCard slug={slug} businessName={businessName} />
              <UnlockCheckoutButton
                slug={slug}
                businessName={businessName}
                niche={niche}
                phone={phone}
                email={email}
                city={city}
                unlockLabel={unlockLabel}
                className="w-full rounded-full bg-[#00ffcc] px-4 py-3 text-sm font-semibold text-[#050507] disabled:opacity-60"
              />
            </div>
            <button type="button" onClick={() => setOpen(false)} className="mt-4 w-full text-sm text-white/55">
              Close
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}