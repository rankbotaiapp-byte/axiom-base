"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useState, Suspense } from "react";
import type { CSSProperties } from "react";
import type { TenantStorefrontConfig } from "@/lib/schemas/tenant";
import { DefaultAssetPlaceholder } from "@/components/default-asset-placeholder";
import { ConversionDrawer } from "./ConversionDrawer";
import { HeroMediaSlot } from "./HeroMediaSlot";
import { CinematicMediaFrame } from "./CinematicMediaFrame";
import { StorefrontHelpFab } from "./StorefrontHelpFab";

const IntentAssist = dynamic(
  () => import("./IntentAssist").then((mod) => ({ default: mod.IntentAssist })),
  { ssr: false },
);
const ConciergeHost = dynamic(
  () => import("@/components/concierge/ConciergeHost").then((mod) => ({ default: mod.ConciergeHost })),
  { ssr: false },
);
const TestDriveDispatchPanel = dynamic(
  () => import("./TestDriveDispatchPanel").then((mod) => ({ default: mod.TestDriveDispatchPanel })),
  { ssr: false },
);
import { isFunnelContext, type FunnelContext } from "@/lib/axiom/intent-timeline";
import { resolveCinemaGrade } from "@/lib/axiom/cinematic-media";
import { UnlockTrialSetupDrawer } from "./UnlockTrialSetupDrawer";
import type { UnlockPhase } from "@/lib/axiom/hydrate-storefront";
import { BarberHero } from "@/components/barber/BarberHero";
import { TattooHero } from "@/components/tattoo/TattooHero";
import { BeautySalonHero } from "@/components/beauty-salon/BeautySalonHero";
import {
  BARBER_UNLOCK_CTA,
  barberDefaultHeroDefaults,
  isBarberCampaign,
  mergeBarberDefaultHero,
} from "@/lib/axiom/barber-outreach";
import {
  TATTOO_UNLOCK_CTA,
  isTattooCampaign,
  mergeTattooDefaultHero,
  tattooDefaultHeroDefaults,
} from "@/lib/axiom/tattoo-outreach";
import {
  BEAUTY_SALON_UNLOCK_CTA,
  beautySalonHeroDefaults,
  isBeautySalonCampaign,
  mergeBeautySalonHero,
} from "@/lib/axiom/beauty-salon-outreach";
import {
  autoRepairSignCopy,
  autoRepairSignOverlayStyle,
  electricalNameplateCopy,
  electricalNameplateOverlayStyle,
  fishingGuideHullCopy,
  fishingGuideSignOverlayStyle,
  barberPlaqueCopy,
  barberSignOverlayStyle,
  tattooPlaqueCopy,
  tattooSignOverlayStyle,
  huntingGuideCrestCopy,
  huntingGuideSignOverlayStyle,
  hvacBillboardCopy,
  hvacBillboardOverlayStyle,
  hvacVanOverlayStyle,
  hvacVanPanelCopy,
} from "@/lib/axiom/landing-preview";
import {
  autoRepairDefaultHeroMedia,
  electricalDefaultHeroMedia,
  fishingGuideDefaultHeroMedia,
  barberDefaultHeroMedia,
  tattooDefaultHeroMedia,
  beautySalonDefaultHeroMedia,
  huntingGuideDefaultHeroMedia,
  formatVanCallout,
  hvacDefaultHeroMedia,
  nicheDefaultHeroConfig,
} from "@/lib/axiom/niche-default-heroes";
import { AutoRepairHero } from "@/components/auto-repair/AutoRepairHero";
import { FishingGuideHero } from "@/components/fishing-guide/FishingGuideHero";
import { HuntingGuideHero } from "@/components/hunting-guide/HuntingGuideHero";
import { ElectricianHero } from "@/components/electrician/ElectricianHero";
import { HvacHero } from "@/components/hvac/HvacHero";
import {
  autoRepairHeroDefaults,
  isAutoRepairCampaign,
  mergeAutoRepairHero,
} from "@/lib/axiom/auto-repair-outreach";
import {
  FISHING_GUIDE_UNLOCK_CTA,
  fishingGuideHeroDefaults,
  isFishingGuideCampaign,
  mergeFishingGuideHero,
} from "@/lib/axiom/fishing-guide-outreach";
import {
  HUNTING_GUIDE_UNLOCK_CTA,
  huntingGuideHeroDefaults,
  isHuntingGuideCampaign,
  mergeHuntingGuideHero,
} from "@/lib/axiom/hunting-guide-outreach";
import { electricianHeroDefaults, isElectricalCampaign, mergeElectricianHero } from "@/lib/axiom/electrician-outreach";
import { hvacHeroDefaults, isHvacCampaign, mergeHvacHero } from "@/lib/axiom/hvac-outreach";
import { emptyOutreachTenant, isPlumbingCampaign } from "@/lib/axiom/plumber-outreach";
import HeroLoop, { mergePlumbingHero, plumbingHeroDefaults } from "@/components/HeroLoop";
import type { ShopProofSlots } from "@/lib/axiom/shop-proof-slots";
import { ProofOfWorkGallery } from "./ProofOfWorkGallery";
import { resolveProofGalleryNiche } from "@/lib/axiom/proof-gallery-niche";
import { StorefrontTeamSection } from "@/components/storefront/StorefrontTeamSection";
import type { Employee, PortfolioItem } from "@/lib/axiom/types";
import {
  resolveServiceIdFromAttribution,
  storefrontAttributionIsEmpty,
  storefrontAttributionToIntakeAnswers,
  type StorefrontAttribution,
} from "@/lib/axiom/storefront-attribution";
import { sendStorefrontPulse } from "@/lib/axiom/storefront-pulse.client";
import type { SituationCreativePack } from "@/lib/axiom/situation-creative-router";

type StorefrontRendererProps = {
  config: TenantStorefrontConfig;
  initialUrgency?: boolean;
  phase?: UnlockPhase;
  proofSlots?: ShopProofSlots | null;
  /** Outreach / preloaded niche hint for curated proof tiles. */
  nicheKey?: string | null;
  /** Pins the intent assist's funnel context (`?ctx=emergency|seasonal|proof|counter`). */
  funnelContext?: FunnelContext | string | null;
  /** Shows the intent debug panel (`?intent_debug=1`). */
  intentDebug?: boolean;
  teamEmployees?: Employee[];
  teamPortfolio?: PortfolioItem[];
  /** Collage / social UTM payload from `searchParams` on `/t/[slug]`. */
  funnelAttribution?: StorefrontAttribution | null;
  situationCreative?: SituationCreativePack | null;
};

type DrawerRequest = {
  serviceId: string | null;
  urgency: boolean;
  employeeId?: string | null;
};

function telHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, "")}`;
}

export function StorefrontRenderer({
  config,
  initialUrgency = false,
  phase = "published",
  proofSlots = null,
  nicheKey = null,
  funnelContext = null,
  intentDebug = false,
  teamEmployees = [],
  teamPortfolio = [],
  funnelAttribution = null,
  situationCreative = null,
}: StorefrontRendererProps) {
  const attribution = useMemo(
    () =>
      funnelAttribution ?? {
        utmSource: "",
        utmMedium: "",
        utmCampaign: "",
        tileId: "",
        collageHash: "",
        postId: "",
        service: "",
        bookHref: "",
        tenantSlug: "",
        situationTag: "",
        channel: "",
        campaignId: "",
      },
    [funnelAttribution],
  );
  const heroHeadline = situationCreative?.headline || config.hero.headline;
  const heroSubhead = situationCreative?.subhead || config.hero.subheadline;
  const attributionAnswers = useMemo(
    () => (storefrontAttributionIsEmpty(attribution) ? {} : storefrontAttributionToIntakeAnswers(attribution)),
    [attribution],
  );
  const attributedServiceId = useMemo(
    () => resolveServiceIdFromAttribution(config.services, attribution),
    [config.services, attribution],
  );
  const galleryNiche = nicheKey ?? resolveProofGalleryNiche(config.slug);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string | null>(null);
  const [drawer, setDrawer] = useState<DrawerRequest | null>(
    initialUrgency ? { serviceId: attributedServiceId, urgency: true } : null,
  );
  const [helpOpen, setHelpOpen] = useState(false);
  const [helpPulse, setHelpPulse] = useState(false);
  const { theme, conversion, trust } = config;
  const style = {
    "--canvasBg": theme.canvasBg || "#050507",
    "--surfaceBg": theme.surfaceBg || "#0B0D12",
    "--primaryAccent": theme.primaryAccent,
    "--secondaryAccent": theme.secondaryAccent,
    "--ringColor": theme.ringColor || theme.primaryAccent,
    "--callCta": theme.callCta || theme.secondaryAccent,
    backgroundColor: "var(--canvasBg)",
    color: "#f4f7fb",
  } as CSSProperties;

  useEffect(() => {
    sendStorefrontPulse({ slug: config.slug, kind: "view", attribution });
  }, [config.slug, attribution]);

  function pulseCall() {
    sendStorefrontPulse({ slug: config.slug, kind: "tap_call", attribution });
  }

  function openBooking(serviceId: string | null = null, employeeId: string | null = selectedEmployeeId) {
    const resolved = serviceId ?? attributedServiceId;
    sendStorefrontPulse({
      slug: config.slug,
      kind: "service_select",
      attribution,
      service: resolved ?? undefined,
    });
    setDrawer({ serviceId: resolved, urgency: false, employeeId });
  }

  function openEmergency(serviceId: string | null = null, employeeId: string | null = selectedEmployeeId) {
    const resolved = serviceId ?? attributedServiceId;
    sendStorefrontPulse({
      slug: config.slug,
      kind: "service_select",
      attribution,
      service: resolved ?? undefined,
    });
    setDrawer({ serviceId: resolved, urgency: true, employeeId });
  }

  const plumbingLoop =
    isPlumbingCampaign(config.slug) ||
    isPlumbingCampaign(config.hero.media.videoUrl) ||
    isPlumbingCampaign(config.hero.media.alt);
  const electricalLoop =
    !plumbingLoop &&
    (isElectricalCampaign(config.slug) ||
      isElectricalCampaign(config.hero.media.videoUrl) ||
      isElectricalCampaign(config.hero.media.alt));
  const hvacLoop =
    !plumbingLoop &&
    !electricalLoop &&
    (isHvacCampaign(config.slug) ||
      isHvacCampaign(config.hero.media.videoUrl) ||
      isHvacCampaign(config.hero.media.alt) ||
      isHvacCampaign(config.hero.eyebrow));
  const autoRepairLoop =
    !plumbingLoop &&
    !electricalLoop &&
    !hvacLoop &&
    (isAutoRepairCampaign(config.slug) ||
      isAutoRepairCampaign(config.hero.media.videoUrl) ||
      isAutoRepairCampaign(config.hero.media.alt) ||
      isAutoRepairCampaign(config.hero.media.posterUrl) ||
      isAutoRepairCampaign(config.hero.eyebrow));
  const fishingGuideLoop =
    !plumbingLoop &&
    !electricalLoop &&
    !hvacLoop &&
    !autoRepairLoop &&
    (isFishingGuideCampaign(config.slug) ||
      isFishingGuideCampaign(config.hero.media.videoUrl) ||
      isFishingGuideCampaign(config.hero.media.alt) ||
      isFishingGuideCampaign(config.hero.media.posterUrl) ||
      isFishingGuideCampaign(config.hero.eyebrow));
  const huntingGuideLoop =
    !plumbingLoop &&
    !electricalLoop &&
    !hvacLoop &&
    !autoRepairLoop &&
    !fishingGuideLoop &&
    (isHuntingGuideCampaign(config.slug) ||
      isHuntingGuideCampaign(config.hero.media.videoUrl) ||
      isHuntingGuideCampaign(config.hero.media.alt) ||
      isHuntingGuideCampaign(config.hero.media.posterUrl) ||
      isHuntingGuideCampaign(config.hero.eyebrow));
  const barberLoop =
    !plumbingLoop &&
    !electricalLoop &&
    !hvacLoop &&
    !autoRepairLoop &&
    !fishingGuideLoop &&
    !huntingGuideLoop &&
    (isBarberCampaign(config.slug) ||
      isBarberCampaign(config.hero.media.videoUrl) ||
      isBarberCampaign(config.hero.media.alt) ||
      isBarberCampaign(config.hero.media.posterUrl) ||
      isBarberCampaign(config.hero.eyebrow));
  const tattooLoop =
    !plumbingLoop &&
    !electricalLoop &&
    !hvacLoop &&
    !autoRepairLoop &&
    !fishingGuideLoop &&
    !huntingGuideLoop &&
    !barberLoop &&
    (isTattooCampaign(config.slug) ||
      isTattooCampaign(config.hero.media.videoUrl) ||
      isTattooCampaign(config.hero.media.alt) ||
      isTattooCampaign(config.hero.media.posterUrl) ||
      isTattooCampaign(config.hero.eyebrow));
  const beautySalonLoop =
    !plumbingLoop &&
    !electricalLoop &&
    !hvacLoop &&
    !autoRepairLoop &&
    !fishingGuideLoop &&
    !huntingGuideLoop &&
    !barberLoop &&
    !tattooLoop &&
    (isBeautySalonCampaign(config.slug) ||
      isBeautySalonCampaign(config.hero.media.videoUrl) ||
      isBeautySalonCampaign(config.hero.media.alt) ||
      isBeautySalonCampaign(config.hero.media.posterUrl) ||
      isBeautySalonCampaign(config.hero.eyebrow));

  const ownerHero = proofSlots?.heroUrl || "";
  const fishingHull = fishingGuideHullCopy(config.businessName, conversion.displayPhone);
  const huntingCrest = huntingGuideCrestCopy(config.businessName, conversion.displayPhone);
  const barberPlaque = barberPlaqueCopy(config.businessName, conversion.displayPhone);
  const tattooPlaque = tattooPlaqueCopy(config.businessName, conversion.displayPhone);
  const guideUnlockCta = tattooLoop
    ? { niche: "tattoo" as const, label: TATTOO_UNLOCK_CTA }
    : beautySalonLoop
      ? { niche: "beauty_salon" as const, label: BEAUTY_SALON_UNLOCK_CTA }
      : barberLoop
        ? { niche: "barber" as const, label: BARBER_UNLOCK_CTA }
        : fishingGuideLoop
          ? { niche: "fishing_guide" as const, label: FISHING_GUIDE_UNLOCK_CTA }
          : huntingGuideLoop
            ? { niche: "hunting_guide" as const, label: HUNTING_GUIDE_UNLOCK_CTA }
            : null;

  return (
    <div
      style={style}
      className={`relative min-h-dvh overflow-x-clip bg-[#050507] text-[#f4f7fb] ${
        phase === "locked" || phase === "draft" ? "pb-36" : ""
      }`}
    >
      {tattooLoop ? (
        <TattooHero
          {...mergeTattooDefaultHero(undefined, {
            ...tattooDefaultHeroDefaults,
            ...tattooDefaultHeroMedia(),
            videoSrc: ownerHero ? "" : config.hero.media.videoUrl || tattooDefaultHeroMedia().videoUrl,
            poster: ownerHero || config.hero.media.posterUrl || tattooDefaultHeroMedia().posterUrl,
            tagline: config.hero.eyebrow || tattooDefaultHeroDefaults.tagline,
            businessName: config.businessName,
            phone: conversion.displayPhone,
            plaqueBusinessLine: tattooPlaque.businessLine,
            plaquePhoneLine: tattooPlaque.phoneLine,
            plaqueOverlayStyle: tattooSignOverlayStyle(),
            primaryCta: { label: conversion.emergencyCtaLabel || tattooDefaultHeroDefaults.primaryCta.label },
            secondaryCta: {
              label: config.hero.primaryCtaLabel || tattooDefaultHeroDefaults.secondaryCta.label,
              href: "#book",
            },
            bg: theme.canvasBg || "#050507",
          })}
          onBook={() => openBooking()}
        />
      ) : null}
      {beautySalonLoop ? (
        <BeautySalonHero
          {...mergeBeautySalonHero(undefined, {
            ...beautySalonHeroDefaults,
            ...beautySalonDefaultHeroMedia(),
            videoSrc: ownerHero
              ? ""
              : config.hero.media.videoUrl || beautySalonDefaultHeroMedia().videoUrl,
            poster: ownerHero || config.hero.media.posterUrl || beautySalonDefaultHeroMedia().posterUrl,
            tagline: config.hero.eyebrow || beautySalonHeroDefaults.tagline,
            businessName: config.businessName,
            phone: conversion.displayPhone,
            primaryCta: { label: conversion.emergencyCtaLabel || beautySalonHeroDefaults.primaryCta.label },
            secondaryCta: {
              label: config.hero.primaryCtaLabel || beautySalonHeroDefaults.secondaryCta.label,
              href: "#book",
            },
            bg: theme.canvasBg || "#050507",
          })}
          onBook={() => openBooking()}
        />
      ) : null}
      {barberLoop ? (
        <BarberHero
          {...mergeBarberDefaultHero(undefined, {
            ...barberDefaultHeroDefaults,
            ...barberDefaultHeroMedia(),
            videoSrc: ownerHero ? "" : config.hero.media.videoUrl || barberDefaultHeroMedia().videoUrl,
            poster: ownerHero || config.hero.media.posterUrl || barberDefaultHeroMedia().posterUrl,
            tagline: config.hero.eyebrow || barberDefaultHeroDefaults.tagline,
            businessName: config.businessName,
            phone: conversion.displayPhone,
            plaqueBusinessLine: barberPlaque.businessLine,
            plaquePhoneLine: barberPlaque.phoneLine,
            plaqueOverlayStyle: barberSignOverlayStyle(),
            primaryCta: { label: conversion.emergencyCtaLabel || barberDefaultHeroDefaults.primaryCta.label },
            secondaryCta: {
              label: config.hero.primaryCtaLabel || barberDefaultHeroDefaults.secondaryCta.label,
              href: "#book",
            },
            bg: theme.canvasBg || "#050507",
          })}
          onBook={() => openBooking()}
        />
      ) : null}
      {huntingGuideLoop ? (
        <HuntingGuideHero
          {...mergeHuntingGuideHero(undefined, {
            ...huntingGuideHeroDefaults,
            ...huntingGuideDefaultHeroMedia(),
            videoSrc: ownerHero
              ? ""
              : config.hero.media.videoUrl || huntingGuideDefaultHeroMedia().videoUrl,
            poster: ownerHero || config.hero.media.posterUrl || huntingGuideDefaultHeroMedia().posterUrl,
            tagline: config.hero.eyebrow || huntingGuideHeroDefaults.tagline,
            businessName: config.businessName,
            phone: conversion.displayPhone,
            crestBusinessLine: huntingCrest.businessLine,
            crestPhoneLine: huntingCrest.phoneLine,
            crestOverlayStyle: huntingGuideSignOverlayStyle(),
            primaryCta: { label: conversion.emergencyCtaLabel || huntingGuideHeroDefaults.primaryCta.label },
            secondaryCta: {
              label: config.hero.primaryCtaLabel || huntingGuideHeroDefaults.secondaryCta.label,
              href: "#book",
            },
            bg: theme.canvasBg || "#050507",
          })}
          onBook={() => openBooking()}
        />
      ) : null}
      {fishingGuideLoop ? (
        <FishingGuideHero
          {...mergeFishingGuideHero(undefined, {
            ...fishingGuideHeroDefaults,
            ...fishingGuideDefaultHeroMedia(),
            videoSrc: ownerHero
              ? ""
              : config.hero.media.videoUrl || fishingGuideDefaultHeroMedia().videoUrl,
            poster: ownerHero || config.hero.media.posterUrl || fishingGuideDefaultHeroMedia().posterUrl,
            tagline: config.hero.eyebrow || fishingGuideHeroDefaults.tagline,
            businessName: config.businessName,
            phone: conversion.displayPhone,
            hullBusinessLine: fishingHull.businessLine,
            hullPhoneLine: fishingHull.phoneLine,
            hullOverlayStyle: fishingGuideSignOverlayStyle(),
            primaryCta: { label: conversion.emergencyCtaLabel || fishingGuideHeroDefaults.primaryCta.label },
            secondaryCta: {
              label: config.hero.primaryCtaLabel || fishingGuideHeroDefaults.secondaryCta.label,
              href: "#book",
            },
            bg: theme.canvasBg || "#050507",
          })}
          onBook={() => openBooking()}
        />
      ) : null}
      {autoRepairLoop ? (
        <AutoRepairHero
          {...mergeAutoRepairHero(undefined, {
            ...autoRepairHeroDefaults,
            ...autoRepairDefaultHeroMedia(),
            videoSrc: ownerHero
              ? ""
              : config.hero.media.videoUrl || autoRepairDefaultHeroMedia().videoUrl,
            poster: ownerHero || config.hero.media.posterUrl || autoRepairDefaultHeroMedia().posterUrl,
            tagline: config.hero.eyebrow || autoRepairHeroDefaults.tagline,
            businessName: config.businessName,
            phone: conversion.displayPhone,
            signText: autoRepairSignCopy(config.businessName, conversion.displayPhone),
            signOverlayStyle: autoRepairSignOverlayStyle(),
            primaryCta: { label: conversion.emergencyCtaLabel || autoRepairHeroDefaults.primaryCta.label },
            secondaryCta: {
              label: config.hero.primaryCtaLabel || autoRepairHeroDefaults.secondaryCta.label,
              href: "#book",
            },
            bg: theme.canvasBg || "#050507",
          })}
          onBook={() => openBooking()}
        />
      ) : null}
      {hvacLoop ? (
        <HvacHero
          {...mergeHvacHero(undefined, {
            ...hvacHeroDefaults,
            ...hvacDefaultHeroMedia(),
            videoSrc: ownerHero ? "" : config.hero.media.videoUrl || hvacDefaultHeroMedia().videoUrl,
            poster: ownerHero || config.hero.media.posterUrl || hvacDefaultHeroMedia().posterUrl,
            tagline: config.hero.eyebrow || hvacHeroDefaults.tagline,
            businessName: config.businessName,
            phone: conversion.displayPhone,
            billboardText: hvacBillboardCopy(config.businessName),
            vanPanelText: hvacVanPanelCopy(config.businessName, conversion.displayPhone),
            billboardOverlayStyle: hvacBillboardOverlayStyle(),
            vanOverlayStyle: hvacVanOverlayStyle(),
            primaryCta: { label: conversion.emergencyCtaLabel || hvacHeroDefaults.primaryCta.label },
            secondaryCta: { label: config.hero.primaryCtaLabel || hvacHeroDefaults.secondaryCta.label, href: "#book" },
            bg: theme.canvasBg || "#050507",
          })}
          onBook={() => openBooking()}
        />
      ) : null}
      {electricalLoop ? (
        <ElectricianHero
          {...mergeElectricianHero(undefined, {
            ...electricianHeroDefaults,
            ...electricalDefaultHeroMedia(),
            videoSrc: ownerHero
              ? ""
              : config.hero.media.videoUrl || electricalDefaultHeroMedia().videoUrl,
            poster: ownerHero || config.hero.media.posterUrl || electricalDefaultHeroMedia().posterUrl,
            tagline: config.hero.eyebrow || electricianHeroDefaults.tagline,
            headline: heroHeadline,
            subhead: heroSubhead,
            businessName: config.businessName,
            phone: conversion.displayPhone,
            nameplateText: electricalNameplateCopy(config.businessName, conversion.displayPhone),
            nameplateOverlayStyle: electricalNameplateOverlayStyle(),
            primaryCta: { label: conversion.emergencyCtaLabel || electricianHeroDefaults.primaryCta.label },
            secondaryCta: { label: config.hero.primaryCtaLabel || electricianHeroDefaults.secondaryCta.label, href: "#book" },
            bg: theme.canvasBg || "#050507",
          })}
          onBook={() => openBooking()}
        />
      ) : null}
      {plumbingLoop ? (
        <HeroLoop
          {...mergePlumbingHero(
            { name: config.businessName, phone: conversion.displayPhone, hero: undefined },
            {
              ...plumbingHeroDefaults,
              videoSrc: ownerHero
                ? ""
                : config.hero.media.videoUrl || nicheDefaultHeroConfig("plumbing").videoUrl || plumbingHeroDefaults.videoSrc,
              poster:
                ownerHero ||
                config.hero.media.posterUrl ||
                nicheDefaultHeroConfig("plumbing").posterUrl ||
                plumbingHeroDefaults.poster,
              tagline: config.hero.eyebrow || plumbingHeroDefaults.tagline,
              headline: heroHeadline,
              subhead: heroSubhead,
              primaryCta: { label: conversion.emergencyCtaLabel || plumbingHeroDefaults.primaryCta!.label },
              secondaryCta: { label: config.hero.primaryCtaLabel || plumbingHeroDefaults.secondaryCta!.label, href: "#book" },
              businessName: config.businessName,
              phone: conversion.displayPhone,
              billboardText: config.businessName,
              vanCallout: formatVanCallout(config.businessName, conversion.displayPhone),
              bg: theme.canvasBg || "#050507",
            },
          )}
        />
      ) : null}
      {(electricalLoop ||
        hvacLoop ||
        autoRepairLoop ||
        fishingGuideLoop ||
        huntingGuideLoop ||
        barberLoop ||
        tattooLoop ||
        beautySalonLoop) &&
      phase === "locked" ? (
        <div className="pointer-events-none absolute right-4 top-3 z-50 sm:right-6">
          <div className="pointer-events-auto max-w-[min(100vw-2rem,280px)]">
            <UnlockTrialSetupDrawer
              slug={config.slug}
              businessName={config.businessName}
              niche={guideUnlockCta?.niche}
              phone={conversion.displayPhone}
              email={conversion.notificationEmail}
              city={conversion.serviceCities[0]}
              unlockLabel={guideUnlockCta?.label}
              className={
                guideUnlockCta
                  ? "[&_button]:text-left [&_button]:text-xs [&_button]:leading-snug sm:[&_button]:text-sm"
                  : undefined
              }
            />
          </div>
        </div>
      ) : null}
      {electricalLoop ||
      hvacLoop ||
      autoRepairLoop ||
      fishingGuideLoop ||
      huntingGuideLoop ||
      barberLoop ||
      tattooLoop ||
      beautySalonLoop ||
      (plumbingLoop && phase === "published") ? null : (
      <header className="sticky top-0 z-40 border-b border-white/10 bg-[var(--canvasBg)] backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold tracking-tight sm:text-base">{config.businessName}</p>
            <p className="truncate text-[11px] uppercase tracking-[0.16em] text-white/55">
              <span className="text-[var(--primaryAccent)]">{config.licenseBadge}</span>
              <span className="px-1 text-white/30">·</span>
              <a
                href={telHref(conversion.displayPhone)}
                className="text-white/80 normal-case tracking-normal"
                onClick={pulseCall}
              >
                {conversion.displayPhone}
              </a>
            </p>
          </div>
          {phase === "locked" ? (
            <UnlockTrialSetupDrawer
              slug={config.slug}
              businessName={config.businessName}
              phone={conversion.displayPhone}
              email={conversion.notificationEmail}
              city={conversion.serviceCities[0]}
            />
          ) : phase === "draft" ? (
            <a href={`/${config.slug}/admin?unlocked=1`} className="rounded-full border border-[var(--primaryAccent)] px-3 py-2 text-sm font-semibold text-[var(--primaryAccent)]">
              Edit in Studio
            </a>
          ) : (
            <button
              type="button"
              onClick={() => openBooking()}
              className="rounded-full bg-[var(--primaryAccent)] px-3 py-2 text-sm font-semibold text-[#050507]"
            >
              {conversion.primaryCtaLabel}
            </button>
          )}
        </div>
      </header>
      )}

      {phase === "locked" || phase === "draft" ? (
        <TestDriveDispatchPanel
          slug={config.slug}
          businessName={config.businessName}
          niche={config.licenseBadge}
          variant="bar"
        />
      ) : null}

      <main>
        {plumbingLoop || electricalLoop || hvacLoop ? null : (
        <section data-axiom-section="hero" className="mx-auto grid max-w-6xl gap-6 px-4 py-8 md:grid-cols-[1.05fr_0.95fr] md:items-center md:py-12">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[var(--primaryAccent)]">{config.hero.eyebrow}</p>
            <h1 className="mt-3 text-4xl font-semibold leading-[1.05] tracking-tight sm:text-5xl">{config.hero.headline}</h1>
            <p className="mt-4 max-w-xl text-base text-white/75">{config.hero.subheadline}</p>
            <p className="mt-4 inline-flex rounded-full border border-white/15 px-3 py-1 text-xs uppercase tracking-[0.14em] text-white/80">
              {config.hero.responseSlaBadge}
            </p>
            <div className="mt-6 flex flex-col gap-3 sm:flex-row">
              <button
                type="button"
                onClick={() => openBooking()}
                className="rounded-full bg-[var(--primaryAccent)] px-5 py-3 text-sm font-semibold text-[#050507]"
              >
                {config.hero.primaryCtaLabel}
              </button>
              {config.hero.secondaryCtaLabel ? (
                <button
                  type="button"
                  onClick={() => openEmergency()}
                  className="rounded-full border border-[var(--secondaryAccent)] px-5 py-3 text-sm font-semibold text-[var(--secondaryAccent)]"
                >
                  {config.hero.secondaryCtaLabel}
                </button>
              ) : null}
            </div>
          </div>
          <HeroMediaSlot
            media={
              proofSlots?.heroUrl
                ? { ...config.hero.media, kind: "image", posterUrl: proofSlots.heroUrl, videoUrl: "" }
                : config.hero.media
            }
            cinemaGrade={theme.cinemaGrade}
            className="relative aspect-[4/5] min-h-[320px] overflow-hidden rounded-3xl border border-white/10 sm:aspect-[5/4]"
          />
        </section>
        )}

        <section data-axiom-section="trust" className="border-y border-white/10 bg-[var(--surfaceBg)]">
          <div className="mx-auto grid max-w-6xl gap-3 px-4 py-4 sm:grid-cols-2 lg:grid-cols-5">
            <TrustFact label="License" value={trust.licenseNumber || "On file"} />
            <TrustFact label="Coverage" value={trust.insuredAndBonded ? "Insured & bonded" : "Ask for proof"} />
            <TrustFact label="Years" value={String(trust.yearsInBusiness)} />
            <TrustFact label="Warranty" value={trust.warrantyHeadline} />
            <TrustFact
              label={trust.ratingSummary.label}
              value={`${trust.ratingSummary.score.toFixed(1)} · ${trust.ratingSummary.count}`}
            />
          </div>
        </section>

        {teamEmployees.length > 0 ? (
          <StorefrontTeamSection
            slug={config.slug}
            employees={teamEmployees}
            portfolio={teamPortfolio}
            selectedEmployeeId={selectedEmployeeId}
            onSelect={setSelectedEmployeeId}
            onBook={(employeeId) => {
              setSelectedEmployeeId(employeeId);
              openBooking(null, employeeId);
            }}
          />
        ) : null}

        <section id="book" data-axiom-section="services" className="mx-auto max-w-6xl px-4 py-12">
          <h2 className="text-2xl font-semibold tracking-tight">Services</h2>
          <div className="mt-5 grid gap-3 md:grid-cols-2">
            {config.services.map((service) => (
              <article
                key={service.id}
                className={`rounded-2xl border bg-[var(--surfaceBg)] p-4 ${
                  attributedServiceId === service.id
                    ? "border-[var(--primaryAccent)] ring-1 ring-[var(--primaryAccent)]/40"
                    : "border-white/10"
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <h3 className="text-lg font-semibold">{service.title}</h3>
                  {service.isEmergencyEligible ? (
                    <span className="shrink-0 rounded-full border border-[var(--secondaryAccent)] px-2 py-1 text-[10px] uppercase tracking-[0.14em] text-[var(--secondaryAccent)]">
                      Emergency
                    </span>
                  ) : null}
                </div>
                <p className="mt-2 text-sm text-white/70">{service.summary}</p>
                <p className="mt-3 text-sm text-white/85">
                  {service.startingPriceLabel}
                  <span className="text-white/40"> · </span>
                  {service.estimatedDuration}
                </p>
                <button
                  type="button"
                  onClick={() => (service.isEmergencyEligible ? openEmergency(service.id) : openBooking(service.id))}
                  className="mt-4 rounded-full border border-[var(--primaryAccent)] px-4 py-2 text-sm font-semibold text-[var(--primaryAccent)]"
                >
                  {service.isEmergencyEligible ? conversion.emergencyCtaLabel : conversion.primaryCtaLabel}
                </button>
              </article>
            ))}
          </div>
        </section>

        <ProofOfWorkGallery
          nicheKey={galleryNiche}
          proofSlots={proofSlots}
          projects={config.projects}
          bookHref={`/${config.slug}/book`}
          cinemaGrade={theme.cinemaGrade}
        />

        <section data-axiom-section="proof" className="mx-auto max-w-6xl px-4 pb-12">
          <div className="grid gap-3 md:grid-cols-2">
            {config.testimonials.map((item) => (
              <blockquote key={item.id} className="rounded-2xl border border-white/10 bg-[var(--surfaceBg)] p-4">
                <p className="text-sm leading-relaxed text-white/85">“{item.quote}”</p>
                <footer className="mt-3 text-xs uppercase tracking-[0.14em] text-white/50">
                  {item.author}
                  {item.detail ? ` · ${item.detail}` : ""}
                </footer>
              </blockquote>
            ))}
          </div>
        </section>

        <footer data-axiom-section="contact" className="border-t border-white/10 bg-[var(--surfaceBg)]">
          <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8">
            <h2 className="text-xl font-semibold">Service area</h2>
            <ul className="flex flex-wrap gap-2">
              {conversion.serviceCities.map((city) => (
                <li key={city} className="rounded-full border border-white/10 px-3 py-1 text-sm text-white/80">
                  {city}
                </li>
              ))}
            </ul>
            <a
              href={telHref(conversion.displayPhone)}
              className="text-lg font-semibold text-[var(--primaryAccent)]"
              onClick={pulseCall}
            >
              {conversion.displayPhone}
            </a>
            <a href={`mailto:${conversion.notificationEmail}`} className="text-sm text-white/60">
              {conversion.notificationEmail}
            </a>
            <button
              type="button"
              onClick={() => openBooking()}
              className="w-full rounded-full bg-[var(--primaryAccent)] px-5 py-3 text-sm font-semibold text-[#050507] sm:w-fit"
            >
              {conversion.primaryCtaLabel}
            </button>
          </div>
        </footer>
      </main>

      <ConversionDrawer
        open={drawer !== null}
        onClose={() => setDrawer(null)}
        config={config}
        serviceId={drawer?.serviceId ?? null}
        urgency={drawer?.urgency ?? false}
        preferredEmployeeId={drawer?.employeeId ?? selectedEmployeeId}
        teamEmployees={teamEmployees}
        attributionAnswers={attributionAnswers}
      />
      <IntentAssist
        scope={config.slug}
        shopName={config.businessName}
        phone={conversion.displayPhone}
        niche={[config.slug, config.licenseBadge, ...config.services.map((service) => service.title)].join(" ")}
        context={isFunnelContext(funnelContext) ? funnelContext : null}
        urgent={initialUrgency}
        blocked={drawer !== null || helpOpen}
        debug={intentDebug}
        onBook={() => openBooking()}
        onEmergency={() => openEmergency()}
        onCallback={() => openBooking()}
        onHelp={() => {
          setHelpPulse(false);
          setHelpOpen(true);
        }}
      />
      <StorefrontHelpFab
        shopName={config.businessName}
        slug={config.slug}
        phone={conversion.displayPhone}
        open={helpOpen}
        onOpenChange={setHelpOpen}
        pulse={helpPulse}
        className={phase === "locked" || phase === "draft" ? "storefront-help-fab--raised" : ""}
        onBook={() => openBooking()}
        onEmergency={() => openEmergency()}
      />
      <Suspense fallback={null}>
        <ConciergeHost
          shopName={config.businessName}
          slug={config.slug}
          niche={config.licenseBadge}
          bookHref={`/${config.slug}/book`}
          blocked={drawer !== null || helpOpen}
          onBook={() => openBooking()}
        />
      </Suspense>
    </div>
  );
}

function TrustFact({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <p className="text-[10px] uppercase tracking-[0.16em] text-white/45">{label}</p>
      <p className="truncate text-sm font-medium text-white/90">{value}</p>
    </div>
  );
}

