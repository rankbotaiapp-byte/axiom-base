"use client";

import { useEffect, useRef } from "react";
import { MASTER_KEY_MIN } from "@/lib/axiom/master-owner";
import {
  beginMasterSessionClaimOnce,
  captureMasterUrlKeyOnce,
  capturedMasterUrlKeySource,
} from "@/lib/axiom/master-session-url";

/**
 * Copy `?unlock=` / `#unlock=` / `?key=` into a ref on the first client
 * render, strip it from the address bar before paint/POST, then claim at most
 * once (Strict Mode safe). With no key, loadDesk probes the existing session
 * (and on localhost dev the server attaches it with zero clicks).
 */
export function useMasterSessionClaim(loadDesk: (key?: string, unlock?: boolean) => Promise<void>): void {
  const capturedKeyRef = useRef<string | null>(null);
  const postedRef = useRef(false);

  if (typeof window !== "undefined" && capturedKeyRef.current === null) {
    capturedKeyRef.current = captureMasterUrlKeyOnce();
  }

  useEffect(() => {
    if (postedRef.current) return;
    if (!beginMasterSessionClaimOnce()) return;
    postedRef.current = true;
    const key = (capturedKeyRef.current ?? "").trim();
    const unlock = capturedMasterUrlKeySource() === "unlock";
    void loadDesk(key.length >= MASTER_KEY_MIN ? key : undefined, unlock);
  }, [loadDesk]);
}
