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

  if (typeof window !== "undefined" && capturedKeyRef.current === null) {
    capturedKeyRef.current = captureMasterUrlKeyOnce();
  }

  useEffect(() => {
    const key = (capturedKeyRef.current ?? "").trim();
    const unlock = capturedMasterUrlKeySource() === "unlock";
    if (key.length >= MASTER_KEY_MIN) {
      if (!beginMasterSessionClaimOnce()) {
        // Strict Mode remount: still probe the HttpOnly cookie — never stay on "Attaching session".
        void loadDesk(undefined);
        return;
      }
      void loadDesk(key, unlock);
      return;
    }
    void loadDesk(undefined);
  }, [loadDesk]);
}
