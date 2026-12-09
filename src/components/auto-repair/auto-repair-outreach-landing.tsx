"use client";

import { useMemo } from "react";
import { TradeOutreachUnlockStrip } from "@/components/storefront/TradeOutreachUnlockStrip";
import {
  AUTO_REPAIR_UNLOCK_CTA,
  autoRepairHeroDefaults,
  mergeAutoRepairHero,
  type OutreachTenant,
} from "@/lib/axiom/auto-repair-outreach";
import {
  autoRepairDefaultHeroMedia,
  autoRepairSignOverlayStyle,
  formatVanCallout,
} from "@/lib/axiom/niche-default-heroes";
import { AutoRepairHero } from "./AutoRepairHero";
import { OutreachProofOfWorkGallery } from "@/components/storefront/ProofOfWorkGallery";
import "./auto-repair-outreach.css";

export function AutoRepairOutreachLive({
  tenant,
  slug,
}: {
  tenant: OutreachTenant;
  studio?: boolean;
  slug: string;
}) {
  const media = autoRepairDefaultHeroMedia();
  const business = tenant.business?.trim() || autoRepairHeroDefaults.businessName;
  const phone = tenant.phone?.trim() || "";

  const hero = useMemo(
    () =>
      mergeAutoRepairHero(undefined, {
        ...autoRepairHeroDefaults,
        ...media,
        videoSrc: media.videoUrl,
        poster: media.posterUrl,
        businessName: business,
        phone,
        signText: formatVanCallout(business, phone),
        signOverlayStyle: autoRepairSignOverlayStyle(),
      }),
    [business, phone],
  );

  return (
    <div className="relative" style={{ minHeight: "100dvh", background: "#050507", color: "#eef6f8" }}>
      <TradeOutreachUnlockStrip
        slug={slug}
        businessName={business}
        phone={phone}
        city={tenant.city}
        niche="auto_repair"
        unlockLabel={AUTO_REPAIR_UNLOCK_CTA}
      />
      <AutoRepairHero {...hero} />
      <OutreachProofOfWorkGallery niche="auto_repair" city={tenant.city} bookHref="#book" />
    </div>
  );
}