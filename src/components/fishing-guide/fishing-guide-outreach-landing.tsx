"use client";

import { useMemo } from "react";
import { UnlockCheckoutButton } from "@/components/storefront/UnlockCheckoutButton";
import {
  FISHING_GUIDE_UNLOCK_CTA,
  fishingGuideHeroDefaults,
  mergeFishingGuideHero,
  type OutreachTenant,
} from "@/lib/axiom/fishing-guide-outreach";
import {
  fishingGuideDefaultHeroMedia,
  fishingGuideHullLettering,
  fishingGuideSignOverlayStyle,
} from "@/lib/axiom/niche-default-heroes";
import { FishingGuideHero } from "./FishingGuideHero";
import { OutreachProofOfWorkGallery } from "@/components/storefront/ProofOfWorkGallery";
import "./fishing-guide-outreach.css";

type FishingGuideOutreachLiveProps = {
  tenant: OutreachTenant;
  studio?: boolean;
  slug: string;
};

export function FishingGuideOutreachLive({ tenant, slug }: FishingGuideOutreachLiveProps) {
  const media = fishingGuideDefaultHeroMedia();
  const business = tenant.business?.trim() || fishingGuideHeroDefaults.businessName;
  const phone = tenant.phone?.trim() || "";
  const hull = fishingGuideHullLettering(business, phone);

  const hero = useMemo(
    () =>
      mergeFishingGuideHero(undefined, {
        ...fishingGuideHeroDefaults,
        videoSrc: media.videoUrl,
        poster: media.posterUrl,
        businessName: business,
        phone,
        hullBusinessLine: hull.businessLine,
        hullPhoneLine: hull.phoneLine,
        hullOverlayStyle: fishingGuideSignOverlayStyle(),
      }),
    [business, hull.businessLine, hull.phoneLine, phone],
  );

  return (
    <div className="relative min-h-dvh bg-[#050507] text-[#eef6f8]">
      <FishingGuideUnlockStrip slug={slug} businessName={business} phone={phone} city={tenant.city} />
      <FishingGuideHero {...hero} />
      <OutreachProofOfWorkGallery niche="fishing_guide" city={tenant.city} bookHref="#book" />
    </div>
  );
}

function FishingGuideUnlockStrip({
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
          niche="fishing_guide"
          phone={phone}
          city={city}
          unlockLabel={FISHING_GUIDE_UNLOCK_CTA}
          className="rounded-full bg-[#00f2fe] px-3 py-2 text-left text-xs font-semibold leading-snug text-[#050507] disabled:opacity-60 sm:text-sm"
        />
      </div>
    </div>
  );
}