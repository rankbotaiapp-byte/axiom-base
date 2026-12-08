"use client";

import { usePathname } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { AxiomStarfieldBackground } from "@/components/AxiomStarfieldBackground";
import { Atmosphere } from "@/app/atmosphere";
import { ConciergeHost } from "@/components/concierge/ConciergeHost";
import { PreviewHostBridge } from "@/components/preview-host-bridge";
import { PageVisibilityMediaGuard } from "@/components/PageVisibilityMediaGuard";

/** Home `/` is the landing document iframe — skip WebGL chrome that delays LCP. */
export default function HomeChrome({ children }: { children: ReactNode }) {
  const path = usePathname();
  const home = path === "/";
  const tenantStorefront = Boolean(path && /^\/t\/[^/]+/.test(path));
  const showLandingChrome = !home && !tenantStorefront;
  return (
    <>
      <PageVisibilityMediaGuard />
      <PreviewHostBridge />
      {showLandingChrome ? <Atmosphere /> : null}
      {showLandingChrome ? <AxiomStarfieldBackground /> : null}
      <div
        className={
          home
            ? "relative z-10 min-h-dvh overflow-x-hidden bg-[#050507]"
            : "relative z-10 min-h-dvh bg-transparent"
        }
      >
        {children}
      </div>
      {home ? (
        <Suspense fallback={null}>
          <ConciergeHost />
        </Suspense>
      ) : null}
    </>
  );
}
