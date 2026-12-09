"use client";

import { useMemo } from "react";
import { UnlockCheckoutButton } from "@/components/storefront/UnlockCheckoutButton";
import {
  TATTOO_UNLOCK_CTA,
  mergeTattooDefaultHero,
  tattooDefaultHeroDefaults,
  type OutreachTenant,
} from "@/lib/axiom/tattoo-outreach";
import {
  tattooDefaultHeroMedia,
  tattooPlaqueLettering,
  tattooSignOverlayStyle,
} from "@/lib/axiom/niche-default-heroes";
import { TattooHero } from "./TattooHero";
import { OutreachProofOfWorkGallery } from "@/components/storefront/ProofOfWorkGallery";
import "./tattoo-default-hero.css";

type TattooOutreachLiveProps = {
  tenant: OutreachTenant;
  studio?: boolean;
  slug: string;
};

/** Outreach storefront preview (`/t/{slug}?niche=tattoo`) — default hero + unlock. */
export function TattooOutreachLive({ tenant, slug }: TattooOutreachLiveProps) {
  const media = tattooDefaultHeroMedia();
  const business = tenant.business?.trim() || tattooDefaultHeroDefaults.businessName;
  const phone = tenant.phone?.trim() || "";
  const plaque = tattooPlaqueLettering(business, phone);

  const hero = useMemo(
    () =>
      mergeTattooDefaultHero(undefined, {
        ...tattooDefaultHeroDefaults,
        videoSrc: media.videoUrl,
        poster: media.posterUrl,
        businessName: business,
        phone,
        plaqueBusinessLine: plaque.businessLine,
        plaquePhoneLine: plaque.phoneLine,
        plaqueOverlayStyle: tattooSignOverlayStyle(),
      }),
    [business, plaque.businessLine, plaque.phoneLine, phone],
  );

  return (
    <div className="relative min-h-dvh bg-[#050507] text-[#eef6f8]">
      <TattooUnlockStrip slug={slug} businessName={business} phone={phone} city={tenant.city} />
      <TattooHero {...hero} />
      <OutreachProofOfWorkGallery niche="tattoo" city={tenant.city} bookHref="#book" />
    </div>
  );
}

function TattooUnlockStrip({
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
          niche="tattoo"
          phone={phone}
          city={city}
          unlockLabel={TATTOO_UNLOCK_CTA}
          className="rounded-full bg-[#00f2fe] px-3 py-2 text-left text-xs font-semibold leading-snug text-[#050507] disabled:opacity-60 sm:text-sm"
        />
      </div>
    </div>
  );
}