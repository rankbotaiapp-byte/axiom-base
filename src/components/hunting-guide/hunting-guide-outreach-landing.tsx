"use client";

import { useMemo } from "react";
import { UnlockCheckoutButton } from "@/components/storefront/UnlockCheckoutButton";
import {
  HUNTING_GUIDE_UNLOCK_CTA,
  huntingGuideHeroDefaults,
  mergeHuntingGuideHero,
  type OutreachTenant,
} from "@/lib/axiom/hunting-guide-outreach";
import {
  huntingGuideCrestLettering,
  huntingGuideDefaultHeroMedia,
  huntingGuideSignOverlayStyle,
} from "@/lib/axiom/niche-default-heroes";
import { HuntingGuideHero } from "./HuntingGuideHero";
import { OutreachProofOfWorkGallery } from "@/components/storefront/ProofOfWorkGallery";
import "./hunting-guide-outreach.css";

type HuntingGuideOutreachLiveProps = {
  tenant: OutreachTenant;
  studio?: boolean;
  slug: string;
};

export function HuntingGuideOutreachLive({ tenant, slug }: HuntingGuideOutreachLiveProps) {
  const media = huntingGuideDefaultHeroMedia();
  const business = tenant.business?.trim() || huntingGuideHeroDefaults.businessName;
  const phone = tenant.phone?.trim() || "";
  const crest = huntingGuideCrestLettering(business, phone);

  const hero = useMemo(
    () =>
      mergeHuntingGuideHero(undefined, {
        ...huntingGuideHeroDefaults,
        videoSrc: media.videoUrl,
        poster: media.posterUrl,
        businessName: business,
        phone,
        crestBusinessLine: crest.businessLine,
        crestPhoneLine: crest.phoneLine,
        crestOverlayStyle: huntingGuideSignOverlayStyle(),
      }),
    [business, crest.businessLine, crest.phoneLine, phone],
  );

  return (
    <div className="relative min-h-dvh bg-[#050507] text-[#eef6f8]">
      <HuntingGuideUnlockStrip slug={slug} businessName={business} phone={phone} city={tenant.city} />
      <HuntingGuideHero {...hero} />
      <OutreachProofOfWorkGallery niche="hunting_guide" city={tenant.city} bookHref="#book" />
    </div>
  );
}

function HuntingGuideUnlockStrip({
  slug,
  businessName,
  phone,
  city,
}: {
  slug: string;
  businessName: string;
  phone: string;
  city?: string;
}) {
  return (
    <div className="pointer-events-none absolute right-4 top-3 z-50 sm:right-6">
      <div className="pointer-events-auto max-w-[min(100vw-2rem,280px)]">
        <UnlockCheckoutButton
          slug={slug}
          businessName={businessName}
          niche="hunting_guide"
          phone={phone}
          city={city}
          unlockLabel={HUNTING_GUIDE_UNLOCK_CTA}
          className="rounded-full bg-[#00f2fe] px-3 py-2 text-left text-xs font-semibold leading-snug text-[#050507] disabled:opacity-60 sm:text-sm"
        />
      </div>
    </div>
  );
}