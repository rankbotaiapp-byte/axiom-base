"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useVisibleInterval } from "@/hooks/use-visible-interval";
import { masterDeskFetch } from "@/lib/axiom/master-desk-client";

const FEED_TIMEOUT_MS = 10_000;

function parseJsonBody<T>(text: string): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error("Response was not JSON");
  }
}

/** One read per feed for both the attention banner and its detail panel. */
export function useMasterFeed<T>(path: string, refreshToken: number) {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const sequence = useRef(0);

  const refresh = useCallback(async () => {
    const current = ++sequence.current;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort("Desk request timed out after 10 seconds"), FEED_TIMEOUT_MS);
    setLoading(true);
    setError("");
    try {
      const response = await masterDeskFetch(path, { cache: "no-store", signal: controller.signal });
      const text = await response.text();
      if (!response.ok) {
        let message = `Desk replied ${response.status}`;
        try {
          const body = parseJsonBody<{ error?: string }>(text);
          if (typeof body.error === "string" && body.error.trim()) message = body.error.trim();
        } catch {
          if (text.trim()) message = `Desk replied ${response.status} (not JSON)`;
        }
        throw new Error(message);
      }
      const next = parseJsonBody<T>(text);
      if (current !== sequence.current) return;
      setData(next);
      setFailed(false);
    } catch (err) {
      if (current !== sequence.current) return;
      setFailed(true);
      setError(err instanceof Error ? err.message : "Feed unavailable");
    } finally {
      window.clearTimeout(timer);
      setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    void refresh();
    return () => {
      sequence.current += 1;
    };
  }, [refresh, refreshToken]);
  useVisibleInterval(() => void refresh(), 60_000);
  return { data, failed, loading, error, refresh };
}

export type MasterFeed<T> = ReturnType<typeof useMasterFeed<T>>;
