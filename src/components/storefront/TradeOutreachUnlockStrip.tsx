"use client";

import { UnlockCheckoutButton } from "@/components/storefront/UnlockCheckoutButton";

type TradeOutreachNiche = "electrical" | "hvac" | "auto_repair";

export function TradeOutreachUnlockStrip({
  slug,
  businessName,
  phone,
  city,
  niche,
  unlockLabel,
}: {
  slug: string;
  businessName: string;
  phone: string;
  city?: string;
  niche: TradeOutreachNiche;
  unlockLabel: string;
}) {
  return (
    <div className="pointer-events-none absolute right-4 top-3 z-50 sm:right-6">
      <div className="pointer-events-auto max-w-[min(100vw-2rem,280px)]">
        <UnlockCheckoutButton
          slug={slug}
          businessName={businessName}
          niche={niche}
          phone={phone}
          city={city}
          unlockLabel={unlockLabel}
          className="rounded-full bg-[#00f2fe] px-3 py-2 text-left text-xs font-semibold leading-snug text-[#050507] disabled:opacity-60 sm:text-sm"
        />
      </div>
    </div>
  );
}