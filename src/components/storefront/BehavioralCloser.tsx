"use client";

import { useEffect, useRef } from "react";
import {
  BEHAVIORAL_DWELL_MS,
  evaluateBehavioralTrigger,
  type BehavioralReason,
} from "@/lib/axiom/storefront-behavioral";

const SESSION_KEY = "axiom.behavioralCloser.v1";

type BehavioralCloserProps = {
  enabled?: boolean;
  onTrigger: (reasons: BehavioralReason[]) => void;
};

export function BehavioralCloser({ enabled = true, onTrigger }: BehavioralCloserProps) {
  const fired = useRef(false);
  const dwellStarted = useRef(Date.now());
  const onTriggerRef = useRef(onTrigger);
  onTriggerRef.current = onTrigger;

  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;
    try {
      if (sessionStorage.getItem(SESSION_KEY) === "1") {
        fired.current = true;
        return;
      }
    } catch {
      /* private mode */
    }

    function emit(extra: { scrollRatio?: number; exitIntent?: boolean; dwellMs?: number }) {
      if (fired.current) return;
      const result = evaluateBehavioralTrigger({
        dwellMs: extra.dwellMs ?? Date.now() - dwellStarted.current,
        scrollRatio: extra.scrollRatio,
        exitIntent: extra.exitIntent,
      });
      if (!result.fire) return;
      fired.current = true;
      try {
        sessionStorage.setItem(SESSION_KEY, "1");
      } catch {
        /* ignore */
      }
      onTriggerRef.current(result.reasons);
    }

    const dwellTimer = window.setTimeout(() => {
      emit({ dwellMs: BEHAVIORAL_DWELL_MS });
    }, BEHAVIORAL_DWELL_MS);

    const afterHoursKick = window.setTimeout(() => {
      emit({});
    }, 3200);

    function onScroll() {
      const doc = document.documentElement;
      const max = Math.max(1, doc.scrollHeight - window.innerHeight);
      emit({ scrollRatio: window.scrollY / max });
    }

    function onMouseOut(event: MouseEvent) {
      if (event.clientY > 8) return;
      if (event.relatedTarget) return;
      emit({ exitIntent: true });
    }

    window.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("mouseout", onMouseOut);

    return () => {
      window.clearTimeout(dwellTimer);
      window.clearTimeout(afterHoursKick);
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("mouseout", onMouseOut);
    };
  }, [enabled]);

  return (
    <span className="sr-only" data-axiom-closer="behavioral">
      Dispatch closer armed
    </span>
  );
}
