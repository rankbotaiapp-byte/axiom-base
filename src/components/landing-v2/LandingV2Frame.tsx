"use client";

import { useEffect, useRef } from "react";
import { useSearchParams } from "next/navigation";
import { normalizeLandingCriticalTrade } from "@/lib/axiom/landing-critical-offer";
import { LANDING_V2_IFRAME_MIN_HEIGHT } from "@/lib/axiom/landing-frame-layout";
import {
  isLandingNicheAuraMessage,
  LANDING_NICHE_AURA,
  resolveLandingPhoneFrameStyle,
  type LandingNicheAuraKey,
  type LandingPhoneFrameStyle,
} from "@/lib/axiom/landing-niche-aura";

function applyAuraVars(el: HTMLElement, aura: (typeof LANDING_NICHE_AURA)[LandingNicheAuraKey]) {
  el.style.setProperty("--niche-glow", aura.glow);
  el.style.setProperty("--niche-accent", aura.accent);
  el.style.setProperty("--niche-wash", aura.wash);
  el.style.setProperty("--niche-spot-x", aura.spotX);
  el.style.setProperty("--niche-spot-y", aura.spotY);
  el.dataset.landingNiche = "";
}

/** Full-bleed host for the exact landing-v2 document (carousel, HELP demo, calculator). */
export default function LandingV2Frame() {
  const search = useSearchParams();
  const hostRef = useRef<HTMLDivElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const params = new URLSearchParams(search.toString());
  params.set("criticalChrome", "1");
  const phoneFrame: LandingPhoneFrameStyle = resolveLandingPhoneFrameStyle(
    search.get("phoneFrame") ?? search.get("phone_frame"),
  );
  params.set("phoneFrame", phoneFrame);
  const src = `/landing-v2.html?${params.toString()}`;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const nicheKey = normalizeLandingCriticalTrade(search.get("niche") || search.get("trade"));
    applyAuraVars(host, LANDING_NICHE_AURA[nicheKey]);
    const shell = document.querySelector(".landing-page-shell");
    if (shell instanceof HTMLElement) applyAuraVars(shell, LANDING_NICHE_AURA[nicheKey]);

    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (!isLandingNicheAuraMessage(event.data)) return;
      const aura = LANDING_NICHE_AURA[event.data.niche] ?? {
        glow: event.data.glow,
        accent: event.data.accent,
        wash: event.data.wash,
        spotX: event.data.spotX,
        spotY: event.data.spotY,
      };
      applyAuraVars(host, aura);
      if (shell instanceof HTMLElement) applyAuraVars(shell, aura);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [search]);

  useEffect(() => {
    const iframe = iframeRef.current;
    if (!iframe) return;
    const origin = window.location.origin;
    const postScroll = () => {
      iframe.contentWindow?.postMessage({ type: "axiom:landing-scroll", scrollY: window.scrollY }, origin);
    };
    window.addEventListener("scroll", postScroll, { passive: true });
    postScroll();
    return () => window.removeEventListener("scroll", postScroll);
  }, [src]);

  return (
    <div
      ref={hostRef}
      data-landing-v2-host
      data-phone-frame={phoneFrame}
      className="landing-v2-host relative isolate w-full overflow-x-clip overflow-y-visible bg-[#050507] [--niche-glow:#ff7a00] [--niche-accent:#ff7a00] [--niche-wash:rgba(255,122,0,0.14)] [--niche-spot-x:46%] [--niche-spot-y:28%]"
      style={{ minHeight: LANDING_V2_IFRAME_MIN_HEIGHT }}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10 transition-[background] duration-150 ease-out"
        style={{
          background: `radial-gradient(ellipse 85% 60% at var(--niche-spot-x) var(--niche-spot-y), var(--niche-wash), transparent 70%)`,
        }}
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[min(58vh,520px)] opacity-80 transition-[box-shadow] duration-150 ease-out"
        style={{
          boxShadow: "inset 0 -120px 160px -100px var(--niche-glow)",
        }}
      />
      <iframe
        ref={iframeRef}
        title="AXIOM"
        src={src}
        className="absolute inset-0 z-[80] h-full w-full border-0 bg-[#050507]"
        style={{ minHeight: LANDING_V2_IFRAME_MIN_HEIGHT }}
        referrerPolicy="strict-origin-when-cross-origin"
        allow="autoplay; fullscreen"
      />
    </div>
  );
}