"use client";

import { useCallback, useEffect, useState } from "react";
import {
  DEFAULT_AUTOPILOT_SWITCHES,
  type AutopilotSwitches,
} from "@/lib/axiom/autopilot-switches";

let cached: AutopilotSwitches | null = null;
let inflight: Promise<AutopilotSwitches> | null = null;

async function fetchSwitches(): Promise<AutopilotSwitches> {
  if (cached) return cached;
  if (inflight) return inflight;
  inflight = fetch("/api/master/switches", { cache: "no-store" })
    .then(async (res) => {
      const body = (await res.json()) as { switches?: AutopilotSwitches };
      const next = body.switches ?? DEFAULT_AUTOPILOT_SWITCHES;
      cached = next;
      return next;
    })
    .catch(() => DEFAULT_AUTOPILOT_SWITCHES)
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

export const AUTOPILOT_SWITCHES_CHANGED = "axiom-switches-changed";

export function invalidateAutopilotSwitchesCache(): void {
  cached = null;
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(AUTOPILOT_SWITCHES_CHANGED));
  }
}

export function useAutopilotSwitches(): {
  switches: AutopilotSwitches;
  ready: boolean;
  refresh: () => Promise<void>;
} {
  const [switches, setSwitches] = useState<AutopilotSwitches>(cached ?? DEFAULT_AUTOPILOT_SWITCHES);
  const [ready, setReady] = useState(cached !== null);

  const refresh = useCallback(async () => {
    cached = null;
    const next = await fetchSwitches();
    setSwitches(next);
    setReady(true);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void fetchSwitches().then((next) => {
      if (!cancelled) {
        setSwitches(next);
        setReady(true);
      }
    });
    const onChange = () => {
      cached = null;
      void fetchSwitches().then((next) => {
        if (!cancelled) setSwitches(next);
      });
    };
    window.addEventListener(AUTOPILOT_SWITCHES_CHANGED, onChange);
    return () => {
      cancelled = true;
      window.removeEventListener(AUTOPILOT_SWITCHES_CHANGED, onChange);
    };
  }, []);

  return { switches, ready, refresh };
}