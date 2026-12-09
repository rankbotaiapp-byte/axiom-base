"use client";

import { useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { AxiomConciergeWidget } from "./AxiomConciergeWidget";
import { useConciergeSignals } from "./useConciergeSignals";
import { useAutopilotSwitches } from "@/hooks/use-autopilot-switches";

export type ConciergeHostProps = {
  shopName?: string;
  slug?: string;
  niche?: string;
  bookHref?: string;
  blocked?: boolean;
  onBook?: () => void;
};

export function ConciergeHost(props: ConciergeHostProps) {
  const path = usePathname() || "/";
  const params = useSearchParams();
  const home = path === "/";
  const tenantMatch = /^\/t\/([^/]+)/.exec(path);
  const storefrontSlug = props.slug || tenantMatch?.[1] || "";
  const active = home || Boolean(storefrontSlug);
  const scope = home ? "landing" : storefrontSlug || "site";
  const surface = home ? "landing" : "storefront";

  const { switches, ready } = useAutopilotSwitches();
  const { signal, leadId, dismiss, markShown } = useConciergeSignals({
    scope,
    surface,
    blocked: props.blocked,
    enabled: ready && switches.concierge_widget,
    exitIntentEnabled: switches.exit_intent_checkin,
  });

  useEffect(() => {
    const tileId = params?.get("tile_id") || "";
    const utmSource = params?.get("utm_source") || "";
    const sheetId = params?.get("sheet_id") || params?.get("utm_campaign") || "";
    const collageHash = params?.get("collage_hash") || "";
    if (!tileId && utmSource !== "autopilot") return;
    if (!tileId) return;
    const id = `collage_${collageHash || tileId}`;
    void fetch("/api/concierge/engage", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        leadId: id,
        event: "clicked",
        tileId,
        sheetId,
        collageHash,
      }),
      keepalive: true,
    });
  }, [params]);

  if (!active || !ready || !switches.concierge_widget) return null;
  /* Home `/` uses the fixed top-bar ASK AXIOM control — skip the duplicate bottom-right pill. */
  if (home) return null;

  return (
    <AxiomConciergeWidget
      scope={scope}
      surface={surface}
      shopName={props.shopName}
      slug={storefrontSlug || props.slug}
      niche={props.niche}
      bookHref={props.bookHref}
      signal={signal}
      leadId={leadId}
      onDismiss={dismiss}
      onShown={markShown}
      onBook={props.onBook}
      photoTriageEnabled={home ? false : switches.emergency_photo_triage}
    />
  );
}