"use client";

import { useMemo } from "react";
import { UnlockCheckoutButton } from "@/components/storefront/UnlockCheckoutButton";
import {
  BARBER_UNLOCK_CTA,
  barberDefaultHeroDefaults,
  mergeBarberDefaultHero,
  type OutreachTenant,
} from "@/lib/axiom/barber-outreach";
import {
  barberDefaultHeroMedia,
  barberPlaqueLettering,
  barberSignOverlayStyle,
} from "@/lib/axiom/niche-default-heroes";
import { BarberHero } from "./BarberHero";
import { OutreachProofOfWorkGallery } from "@/components/storefront/ProofOfWorkGallery";
import "./barber-default-hero.css";

type BarberOutreachLiveProps = {
  tenant: OutreachTenant;
  studio?: boolean;
  slug: string;
};

/** Outreach storefront preview (`/t/{slug}?niche=barber`) — default hero + unlock. */
export function BarberOutreachLive({ tenant, slug }: BarberOutreachLiveProps) {
  const media = barberDefaultHeroMedia();
  const business = tenant.business?.trim() || barberDefaultHeroDefaults.businessName;
  const phone = tenant.phone?.trim() || "";
  const plaque = barberPlaqueLettering(business, phone);

  const hero = useMemo(
    () =>
      mergeBarberDefaultHero(undefined, {
        ...barberDefaultHeroDefaults,
        videoSrc: media.videoUrl,
        poster: media.posterUrl,
        businessName: business,
        phone,
        plaqueBusinessLine: plaque.businessLine,
        plaquePhoneLine: plaque.phoneLine,
        plaqueOverlayStyle: barberSignOverlayStyle(),
      }),
    [business, plaque.businessLine, plaque.phoneLine, phone],
  );

  return (
    <div className="relative min-h-dvh bg-[#050507] text-[#eef6f8]">
      <BarberUnlockStrip slug={slug} businessName={business} phone={phone} city={tenant.city} />
      <BarberHero {...hero} />
      <OutreachProofOfWorkGallery niche="barber" city={tenant.city} bookHref="#book" />
    </div>
  );
}

function BarberUnlockStrip({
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
          niche="barber"
          phone={phone}
          city={city}
          unlockLabel={BARBER_UNLOCK_CTA}
          className="rounded-full bg-[#00f2fe] px-3 py-2 text-left text-xs font-semibold leading-snug text-[#050507] disabled:opacity-60 sm:text-sm"
        />
      </div>
    </div>
  );
}