"use client";

import { useMemo } from "react";
import { TradeOutreachUnlockStrip } from "@/components/storefront/TradeOutreachUnlockStrip";
import {
  HVAC_UNLOCK_CTA,
  hvacHeroDefaults,
  mergeHvacHero,
  type OutreachTenant,
} from "@/lib/axiom/hvac-outreach";
import {
  formatVanCallout,
  hvacBillboardOverlayStyle,
  hvacDefaultHeroMedia,
  hvacVanOverlayStyle,
} from "@/lib/axiom/niche-default-heroes";
import { HvacHero } from "./HvacHero";
import { OutreachProofOfWorkGallery } from "@/components/storefront/ProofOfWorkGallery";
import "./hvac-outreach.css";

export function HvacOutreachLive({
  tenant,
  slug,
}: {
  tenant: OutreachTenant;
  studio?: boolean;
  slug: string;
}) {
  const media = hvacDefaultHeroMedia();
  const business = tenant.business?.trim() || hvacHeroDefaults.businessName;
  const phone = tenant.phone?.trim() || "";

  const hero = useMemo(
    () =>
      mergeHvacHero(undefined, {
        ...hvacHeroDefaults,
        ...media,
        businessName: business,
        phone,
        billboardText: business,
        vanPanelText: formatVanCallout(business, phone),
        billboardOverlayStyle: hvacBillboardOverlayStyle(),
        vanOverlayStyle: hvacVanOverlayStyle(),
      }),
    [business, phone],
  );

  return (
    <div className="ho-root relative" style={{ minHeight: "100dvh", background: "#050507", color: "#eef6f8" }}>
      <TradeOutreachUnlockStrip
        slug={slug}
        businessName={business}
        phone={phone}
        city={tenant.city}
        niche="hvac"
        unlockLabel={HVAC_UNLOCK_CTA}
      />
      <HvacHero {...hero} />
      <OutreachProofOfWorkGallery niche="hvac" city={tenant.city} bookHref="#book" />
    </div>
  );
}