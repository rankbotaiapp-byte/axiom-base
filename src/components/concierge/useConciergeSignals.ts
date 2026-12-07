"use client";

import { useEffect, useRef, useState } from "react";
import { evaluateBehavioralTrigger } from "@/lib/axiom/storefront-behavioral";

const SESSION_SHOWN = "axiom_concierge_shown";
const LEAD_KEY = "axiom_concierge_lead";

export type ConciergeSurface = "landing" | "storefront";

export type ConciergeSignal = {
  open: boolean;
  reasons: string[];
};

function leadIdForScope(scope: string): string {
  if (typeof window === "undefined") return `con_${scope}`;
  const key = `${LEAD_KEY}_${scope}`;
  const existing = window.sessionStorage.getItem(key);
  if (existing) return existing;
  const id = `con_${scope}_${Math.random().toString(36).slice(2, 10)}`;
  window.sessionStorage.setItem(key, id);
  return id;
}

export function useConciergeSignals(input: {
  scope: string;
  surface: ConciergeSurface;
  blocked?: boolean;
  enabled?: boolean;
  exitIntentEnabled?: boolean;
}): { signal: ConciergeSignal; leadId: string; dismiss: () => void; markShown: () => void } {
  const [signal, setSignal] = useState<ConciergeSignal>({ open: false, reasons: [] });
  const leadId = leadIdForScope(input.scope);
  const pricingEnteredAt = useRef<number | null>(null);
  const maxScroll = useRef(0);
  const lastScrollY = useRef(0);
  const rapidUpTicks = useRef(0);
  const fired = useRef(false);

  const dismiss = () => setSignal({ open: false, reasons: [] });
  const markShown = () => {
    window.sessionStorage.setItem(SESSION_SHOWN, "1");
    fired.current = true;
    dismiss();
  };

  useEffect(() => {
    if (input.enabled === false || input.blocked || fired.current) return;
    if (typeof window !== "undefined" && window.sessionStorage.getItem(SESSION_SHOWN) === "1") {
      fired.current = true;
      return;
    }

    function maybeFire(reasons: string[]) {
      if (fired.current || reasons.length === 0) return;
      fired.current = true;
      setSignal({ open: true, reasons });
    }

    function onScroll() {
      const doc = document.documentElement;
      const scrollable = Math.max(1, doc.scrollHeight - window.innerHeight);
      const ratio = window.scrollY / scrollable;
      maxScroll.current = Math.max(maxScroll.current, ratio);
      if (window.scrollY < lastScrollY.current - 18) {
        rapidUpTicks.current += 1;
      } else {
        rapidUpTicks.current = Math.max(0, rapidUpTicks.current - 1);
      }
      lastScrollY.current = window.scrollY;

      const dwellMs =
        pricingEnteredAt.current === null ? 0 : Math.max(0, Date.now() - pricingEnteredAt.current);
      const mobileHesitation =
        window.innerWidth < 768 && rapidUpTicks.current >= 3 && maxScroll.current > 0.2;
      const trigger = evaluateBehavioralTrigger({
        dwellMs,
        scrollRatio: maxScroll.current,
        exitIntent: false,
      });
      const reasons = [...trigger.reasons];
      if (input.exitIntentEnabled !== false && mobileHesitation) reasons.push("exit_intent");
      maybeFire(reasons);
    }

    function onExitIntent(event: MouseEvent) {
      if (input.exitIntentEnabled === false) return;
      if (window.innerWidth < 768) return;
      if (event.clientY > 12) return;
      const dwellMs =
        pricingEnteredAt.current === null ? 0 : Math.max(0, Date.now() - pricingEnteredAt.current);
      const trigger = evaluateBehavioralTrigger({
        dwellMs,
        scrollRatio: maxScroll.current,
        exitIntent: true,
      });
      maybeFire(trigger.reasons);
    }

    function wirePricingWatch() {
      const selectors =
        input.surface === "landing"
          ? ["#pricing", "[data-axiom-pricing]", "[data-axiom-section='pricing']"]
          : ["#book", "[data-axiom-section='services']", "[data-axiom-section='contact']"];
      const seen = new Set<Element>();
      for (const sel of selectors) {
        document.querySelectorAll(sel).forEach((node) => seen.add(node));
      }
      const observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting && entry.intersectionRatio > 0.35) {
              if (pricingEnteredAt.current === null) pricingEnteredAt.current = Date.now();
            }
          }
        },
        { threshold: [0.35, 0.55] },
      );
      seen.forEach((node) => observer.observe(node));
      return () => observer.disconnect();
    }

    window.addEventListener("scroll", onScroll, { passive: true });
    if (input.exitIntentEnabled !== false) {
      document.documentElement.addEventListener("mouseleave", onExitIntent);
    }
    const disconnectPricing = wirePricingWatch();
    return () => {
      window.removeEventListener("scroll", onScroll);
      document.documentElement.removeEventListener("mouseleave", onExitIntent);
      disconnectPricing();
    };
  }, [input.blocked, input.enabled, input.exitIntentEnabled, input.surface]);

  return { signal, leadId, dismiss, markShown };
}