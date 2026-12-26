"use client";

import { GoogleReviewUrlCard } from "@/components/admin/GoogleReviewUrlCard";
import { AxiomBusinessNumberCard } from "@/components/storefront/AxiomBusinessNumberCard";
import { StorefrontDomainCard } from "@/components/tenant/StorefrontDomainCard";
import StripeConnectDashboard from "@/components/StripeConnectDashboard";

const PLATFORMS = [
  { id: "facebook", label: "Facebook" },
  { id: "instagram", label: "Instagram" },
  { id: "gbp", label: "Google Business" },
] as const;

export function OwnerAccountsWorkspace({
  slug,
  shopId,
  shopName,
  readonly,
  funded,
}: {
  slug: string;
  shopId: string;
  shopName: string;
  readonly: boolean;
  funded: boolean;
}) {
  return (
    <section className="grid max-w-full gap-4 overflow-x-hidden" data-owner-desk="accounts">
      <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
        <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#00f2fe]">Social connect</p>
        <p className="mt-2 text-sm text-white/65">Connect or reconnect once. This desk never shows tokens.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {PLATFORMS.map((row) => (
            <a
              key={row.id}
              href={`/api/social/oauth?platform=${row.id}&shop=${encodeURIComponent(shopId)}`}
              className="inline-flex min-h-11 items-center rounded-full border border-[#00f2fe]/40 px-4 font-mono text-[10px] uppercase tracking-[0.12em] text-[#00f2fe]"
            >
              Connect {row.label}
            </a>
          ))}
        </div>
      </div>
      <StorefrontDomainCard shopSlug={slug} funded={funded} />
      <AxiomBusinessNumberCard slug={slug} businessName={shopName} showInstructions />
      <GoogleReviewUrlCard slug={slug} readonly={readonly} />
      <StripeConnectDashboard shopSlug={slug} readonly={readonly} />
    </section>
  );
}
