"use client";

import { AutopilotCockpitHero } from "@/components/autopilot/AutopilotCockpitHero";
import styles from "@/components/autopilot/autopilot.module.css";
import {
  LANDING_HERO_CLAIM,
  LANDING_HERO_FALLBACK,
  LANDING_HERO_HEADLINE,
  LANDING_HERO_LOOP,
  LANDING_HERO_PRICE,
  LANDING_HERO_PROOF,
  LANDING_REVENUE_MACHINE_HERO,
} from "@/lib/axiom/landing-hero";

interface AxiomHeroStageProps {
  panelSrc?: string;
  onStart?: () => void;
  onProof?: () => void;
  priceNote?: string;
}

export default function AxiomHeroStage({
  panelSrc = LANDING_REVENUE_MACHINE_HERO,
  onStart,
  onProof,
  priceNote = LANDING_HERO_PRICE,
}: AxiomHeroStageProps) {
  return (
    <AutopilotCockpitHero videoSrc={LANDING_HERO_LOOP} fallbackSrcs={[panelSrc, LANDING_HERO_FALLBACK]}>
      <div className={styles.ctaRow}>
        <button type="button" onClick={onStart} className={`${styles.ctaGold} ax-btn-multiline`}>
          {LANDING_HERO_CLAIM}
        </button>
        <a
          href="#proof"
          className={`${styles.ctaGhost} ax-btn-multiline`}
          onClick={(event) => {
            if (!onProof) return;
            event.preventDefault();
            onProof();
          }}
        >
          {LANDING_HERO_PROOF}
        </a>
      </div>
      <p className={styles.price}>{priceNote}</p>
      <p className="sr-only">{LANDING_HERO_HEADLINE}</p>
    </AutopilotCockpitHero>
  );
}
