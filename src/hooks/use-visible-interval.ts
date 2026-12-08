"use client";

import { useEffect, useRef } from "react";
import { usePageVisibility } from "@/hooks/use-page-visibility";

/**
 * Runs `callback` on a fixed interval only while the tab is visible.
 * When the tab returns to the foreground, fires once immediately.
 */
export function useVisibleInterval(callback: () => void, intervalMs: number | null | undefined): void {
  const visible = usePageVisibility();
  const callbackRef = useRef(callback);
  callbackRef.current = callback;
  const wasHiddenRef = useRef(false);

  useEffect(() => {
    if (!visible) {
      wasHiddenRef.current = true;
      return;
    }
    if (wasHiddenRef.current) {
      wasHiddenRef.current = false;
      callbackRef.current();
    }
    if (!intervalMs || intervalMs <= 0) return;
    const id = window.setInterval(() => {
      if (!document.hidden) callbackRef.current();
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [visible, intervalMs]);
}