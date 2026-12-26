"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AxiomSpaceOrbitCanvas } from "@/components/axiom/AxiomSpaceOrbitCanvas";
import { AXIOM_COMPACT_FAB_CLASS } from "@/components/AxiomChatDrawer";
import { masterDeskError, masterDeskFetch } from "@/lib/axiom/master-desk-client";
import { clearMasterSession } from "@/lib/axiom/master-session-client";
import type { MasterTenant } from "@/lib/axiom/master-dashboard";
import type { TreasuryHealth } from "@/lib/axiom/master-treasury.types";
import type { ContentQueue, ContentState } from "@/lib/axiom/master-content-queue.server";
import { useMasterFeed } from "./useMasterFeed";
import { ContentApprovalQueuePanel } from "./ContentApprovalQueuePanel";
import { GrowthTreasuryCard } from "@/components/master/GrowthTreasuryCard";
import { AutopilotApprovalQueue } from "@/components/master/AutopilotApprovalQueue";
import { SocialTokenHealthStrip } from "@/components/master/SocialTokenHealthStrip";
import { ZernioSocialFleetPanel } from "@/components/master/ZernioSocialFleetPanel";
import { MasterWatchdogCard } from "@/components/master/MasterWatchdogCard";
import { MasterCommandConsole } from "@/components/master/MasterCommandConsole";
import { DailyCockpit } from "@/components/master/DailyCockpit";
import { ContentDraftQueue } from "@/components/master/ContentDraftQueue";
import { AutopilotCollageStudio } from "@/components/master/AutopilotCollageStudio";
import { AxiomBrandAutopilotWorkspace } from "@/components/master/AxiomBrandAutopilotWorkspace";
import { AutopilotSwitchesCard } from "@/components/master/AutopilotSwitchesCard";
import { PlatformGuardrailsCard } from "@/components/master/PlatformGuardrailsCard";
import { MasterCopilotBanner } from "@/components/master/MasterCopilotBanner";
import { LiveTreasuryBar } from "@/components/master/LiveTreasuryBar";
import { VendorRunwayStrip } from "@/components/master/VendorRunwayStrip";
import { LiveOutreachOptimizer } from "@/components/master/LiveOutreachOptimizer";
import { DatasetBrowser } from "@/components/master/dataset-browser";
import { MarginProtectionCard } from "@/components/axiom/cards/MarginProtectionCard";
import { PageVisibilityMediaGuard } from "@/components/PageVisibilityMediaGuard";
import { MasterZone1HealthStrip } from "@/components/master/zones/MasterZone1HealthStrip";
import { MasterZone3FunnelMonitor } from "@/components/master/zones/MasterZone3FunnelMonitor";
import { MasterZone4NichePuller } from "@/components/master/zones/MasterZone4NichePuller";
import { MasterAdvancedDiagnostics } from "@/components/master/zones/MasterAdvancedDiagnostics";

export function MasterAdminDashboard() {
  const router = useRouter();
  const [tenants, setTenants] = useState<MasterTenant[]>([]);
  const [deskRefreshToken, setDeskRefreshToken] = useState(0);
  const [treasuryRefreshToken, setTreasuryRefreshToken] = useState(0);
  const [lockBusy, setLockBusy] = useState(false);
  const [spotlightTarget, setSpotlightTarget] = useState<string | null>(null);
  const [loadNote, setLoadNote] = useState("");
  const [contentFilter, setContentFilter] = useState<ContentState>("pending_review");
  const [contentRevision, setContentRevision] = useState(0);
  const health = useMasterFeed<TreasuryHealth>("/api/master/treasury-health", treasuryRefreshToken);
  const content = useMasterFeed<ContentQueue>("/api/master/content-queue", deskRefreshToken);

  const live = true;

  useEffect(() => {
    if (!spotlightTarget) return;
    const el = document.querySelector(`[data-copilot-target="${spotlightTarget}"]`);
    if (!(el instanceof HTMLElement)) return;
    el.setAttribute("data-copilot-spotlight", "true");
    const timer = window.setTimeout(() => {
      el.removeAttribute("data-copilot-spotlight");
      setSpotlightTarget(null);
    }, 6000);
    return () => {
      window.clearTimeout(timer);
      el.removeAttribute("data-copilot-spotlight");
    };
  }, [spotlightTarget]);

  const loadTenants = useCallback(async () => {
    const res = await masterDeskFetch("/api/master/tenants");
    if (res.status === 401) {
      await clearMasterSession().catch(() => undefined);
      router.refresh();
      return;
    }
    if (!res.ok) {
      setLoadNote(await masterDeskError(res));
      return;
    }
    const body = (await res.json()) as { tenants?: MasterTenant[] };
    setTenants(Array.isArray(body.tenants) ? body.tenants : []);
    setLoadNote("");
  }, [router]);

  useEffect(() => {
    void loadTenants();
  }, [loadTenants, deskRefreshToken]);

  const scrollToCopilotTarget = useCallback((_section: string, targetControlId: string) => {
    if (targetControlId.startsWith("vendor-") || targetControlId === "live-treasury-bar") {
      document.querySelector('[data-zone="health"]')?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    if (targetControlId === "content-approval-queue") {
      setContentFilter(_section === "failed" ? "failed" : "pending_review");
    }
    const details = document.querySelector(`[data-copilot-target="${targetControlId}"]`)?.closest("details")
      ?? document.querySelector("details");
    if (details && !details.open) details.open = true;
    window.setTimeout(() => {
      document.querySelector(`[data-copilot-target="${targetControlId}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 200);
  }, []);

  const lockDesk = useCallback(async () => {
    setLockBusy(true);
    try {
      await clearMasterSession();
      router.refresh();
    } finally {
      setLockBusy(false);
    }
  }, [router]);

  return (
    <div className="axiom-master-desk relative min-h-dvh bg-[#050507] text-white">
      <PageVisibilityMediaGuard />
      <AxiomSpaceOrbitCanvas anchor={null} />
      <div className="relative z-10 mx-auto min-h-dvh max-w-[1400px] px-4 py-6 pb-28 sm:px-8">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.2em] text-[#00ffcc]">Axiom</p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight">Command desk</h1>
            <p className="mt-1 text-sm text-white/50">Plain-English health, funnel, and niche lists — details tucked below.</p>
          </div>
          <button
            type="button"
            onClick={() => void lockDesk()}
            disabled={lockBusy}
            className="rounded-full border border-white/20 px-3 py-1.5 text-xs text-white/55 hover:border-[#ff2a3d]/45 hover:text-[#ff6b7a] disabled:opacity-40"
          >
            {lockBusy ? "Locking…" : "Lock desk"}
          </button>
        </header>

        {loadNote ? <p className="mt-3 text-sm text-white/50">{loadNote}</p> : null}

        <div className="mt-8 space-y-8">
          <div data-zone="health">
            <MasterZone1HealthStrip feed={health} tenants={tenants} />
          </div>

          <MasterCopilotBanner
            attached={live}
            guideMode={false}
            attentionOnly
            health={health}
            content={content}
            refreshToken={deskRefreshToken + contentRevision}
            onNavigate={scrollToCopilotTarget}
            onSpotlight={(id) => setSpotlightTarget(id)}
            onRefreshed={() => {
              setDeskRefreshToken((n) => n + 1);
              setTreasuryRefreshToken((n) => n + 1);
              void loadTenants();
              router.refresh();
            }}
          />

          <MasterZone3FunnelMonitor />

          <MasterZone4NichePuller />
        </div>

        <MasterAdvancedDiagnostics>
          <p data-copilot-target="master-session-attach" className="text-xs text-[#00ffcc]/80">
            Master session unlocked
          </p>

          <LiveTreasuryBar refreshToken={treasuryRefreshToken} />
          <VendorRunwayStrip refreshToken={treasuryRefreshToken} />

          <MasterCopilotBanner
            attached={live}
            guideMode={false}
            refreshToken={deskRefreshToken}
            onNavigate={scrollToCopilotTarget}
            onSpotlight={(id) => setSpotlightTarget(id)}
            onRefreshed={() => {
              setDeskRefreshToken((n) => n + 1);
              setTreasuryRefreshToken((n) => n + 1);
              void loadTenants();
              router.refresh();
            }}
          />

          <AutopilotSwitchesCard attached={live} guideMode={false} />
          <PlatformGuardrailsCard attached={live} guideMode={false} />
          <DailyCockpit attached={live} />
          <LiveOutreachOptimizer attached={live} />
          <MasterCommandConsole attached={live} />
          <ContentDraftQueue attached={live} />
          <SocialTokenHealthStrip attached={live} />
          <ZernioSocialFleetPanel attached={live} refreshToken={contentRevision} onRetried={content.refresh} />
          <ContentApprovalQueuePanel feed={content} filter={contentFilter} onFilter={setContentFilter}
            onChanged={() => setContentRevision((n) => n + 1)} />
          <AutopilotApprovalQueue attached={live} />
          <GrowthTreasuryCard attached={live} />
          <MarginProtectionCard />
          <MasterWatchdogCard attached={live} />
          <AxiomBrandAutopilotWorkspace attached={live} />
          <AutopilotCollageStudio attached={live} />
          <DatasetBrowser attached={live} />
        </MasterAdvancedDiagnostics>
      </div>

      <button
        type="button"
        onClick={() => router.push("/companion")}
        className={`fixed bottom-6 right-6 z-[66] sm:bottom-8 sm:right-8 ${AXIOM_COMPACT_FAB_CLASS}`}
        aria-label="Open Axiom companion"
      >
        ▶ Ask Axiom
      </button>
    </div>
  );
}