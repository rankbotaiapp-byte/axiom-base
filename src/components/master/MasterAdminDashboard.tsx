"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ActiveLeadsCard } from "@/components/axiom/cards/ActiveLeadsCard";
import { MarginProtectionCard } from "@/components/axiom/cards/MarginProtectionCard";
import { AxiomSpaceOrbitCanvas } from "@/components/axiom/AxiomSpaceOrbitCanvas";
import { AXIOM_COMPACT_FAB_CLASS } from "@/components/AxiomChatDrawer";
import { AxiomTelemetryProvider, useAxiomTelemetry } from "@/context/AxiomTelemetryContext";
import { useMasterSessionClaim } from "@/hooks/use-master-session-claim";
import { masterDeskError, masterDeskFetch } from "@/lib/axiom/master-desk-client";
import {
  attachMasterSessionCookieOnly,
  claimMasterSession,
  fetchMasterSession,
} from "@/lib/axiom/master-session-client";
import { hasStoredMasterBypassKey, readMasterBypassKey } from "@/lib/axiom/master-desk-client";
import { DatasetBrowser } from "@/components/master/dataset-browser";
import { GrowthTreasuryCard } from "@/components/master/GrowthTreasuryCard";
import { AutopilotApprovalQueue } from "@/components/master/AutopilotApprovalQueue";
import { SocialTokenHealthStrip } from "@/components/master/SocialTokenHealthStrip";
import { MasterWatchdogCard } from "@/components/master/MasterWatchdogCard";
import { MasterCommandConsole } from "@/components/master/MasterCommandConsole";
import { DailyCockpit } from "@/components/master/DailyCockpit";
import { ContentDraftQueue } from "@/components/master/ContentDraftQueue";
import { MasterKeyInput } from "@/components/master/MasterKeyInput";
import { AutopilotCollageStudio } from "@/components/master/AutopilotCollageStudio";
import { AxiomBrandAutopilotWorkspace } from "@/components/master/AxiomBrandAutopilotWorkspace";
import { AutopilotSwitchesCard } from "@/components/master/AutopilotSwitchesCard";
import { PlatformGuardrailsCard } from "@/components/master/PlatformGuardrailsCard";
import { MasterCopilotBanner } from "@/components/master/MasterCopilotBanner";
import { MASTER_KEY_MIN } from "@/lib/axiom/master-owner";
import { PageVisibilityMediaGuard } from "@/components/PageVisibilityMediaGuard";
import { useVisibleInterval } from "@/hooks/use-visible-interval";

const GUIDE_MODE_KEY = "axiom_master_guide_mode_v1";

const CREDIT_CENTS = 4;

const NAV = [
  { id: "command", label: "Command Center" },
  { id: "queue", label: "Action Queue" },
  { id: "studio", label: "Studio & Branding" },
  { id: "leads", label: "Autopilot Leads" },
  { id: "trials", label: "Stripe Trials ($1)" },
  { id: "margin", label: "Margin Protection" },
  { id: "growth", label: "Growth & Treasury" },
  { id: "settings", label: "System Settings" },
] as const;

type SectionId = (typeof NAV)[number]["id"];

type TenantRow = {
  name: string;
  slug: string;
  niche: string;
  subscriptionStatus: string;
  mrrCents: number;
};

type DeskNumbers = {
  trials: number;
  leads: number;
  credits: number;
  creditCents: number;
  states: { state: string; count: number }[];
  tenants: TenantRow[];
  note: string;
  sessionError: string;
};

type DeskPhase = "loading" | "need-key" | "attached" | "denied";

const EMPTY: DeskNumbers = {
  trials: 0,
  leads: 0,
  credits: 0,
  creditCents: 0,
  states: [],
  tenants: [],
  note: "",
  sessionError: "",
};

function money(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  return `${sign}$${(Math.abs(cents) / 100).toFixed(2)}`;
}

function exposureOf(numbers: DeskNumbers) {
  const revenueCents = numbers.trials * 100;
  const creditCents = numbers.creditCents;
  const covered = creditCents <= revenueCents;
  const ratio = revenueCents === 0 ? (creditCents === 0 ? 0 : 1) : Math.min(1, creditCents / revenueCents);
  return { revenueCents, creditCents, covered, ratio, netCents: revenueCents - creditCents };
}

export function MasterAdminDashboard() {
  return (
    <AxiomTelemetryProvider>
      <MasterAdminDashboardInner />
    </AxiomTelemetryProvider>
  );
}

function MasterAdminDashboardInner() {
  const router = useRouter();
  const telemetry = useAxiomTelemetry();
  const [section, setSection] = useState<SectionId>("command");
  const [phase, setPhase] = useState<DeskPhase>("loading");
  const [numbers, setNumbers] = useState<DeskNumbers>(EMPTY);
  const [configured, setConfigured] = useState(false);
  const [keyDraft, setKeyDraft] = useState("");
  const [attachBusy, setAttachBusy] = useState(false);
  const [pulseNote, setPulseNote] = useState("");
  const [pulsing, setPulsing] = useState<"good" | "warning" | "alert" | null>(null);
  const [guideMode, setGuideMode] = useState(true);
  const [spotlightTarget, setSpotlightTarget] = useState<string | null>(null);
  const [deskRefreshToken, setDeskRefreshToken] = useState(0);
  const [settingsKeyDraft, setSettingsKeyDraft] = useState("");
  const [settingsAttachBusy, setSettingsAttachBusy] = useState(false);
  const [settingsAttachStatus, setSettingsAttachStatus] = useState("");
  const sweep = "Standing by. A sweep stays a dry run unless outreach is live.";

  useEffect(() => {
    try {
      const raw = localStorage.getItem(GUIDE_MODE_KEY);
      if (raw === "0") setGuideMode(false);
    } catch {
      /* ignore */
    }
  }, []);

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

  function setGuideModePersist(on: boolean) {
    setGuideMode(on);
    try {
      localStorage.setItem(GUIDE_MODE_KEY, on ? "1" : "0");
    } catch {
      /* ignore */
    }
  }

  const navigateCopilotTarget = useCallback((nextSection: string, _targetControlId: string) => {
    if (NAV.some((item) => item.id === nextSection)) {
      setSection(nextSection as SectionId);
    }
  }, []);

  const focusMasterSessionUnlock = useCallback(() => {
    setSection("settings");
    window.setTimeout(() => {
      document
        .querySelector('[data-copilot-target="master-session-attach"]')
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
      const input = document.getElementById("master-session-unlock-input");
      if (input instanceof HTMLInputElement) input.focus();
    }, 120);
  }, []);

  /**
   * Telemetry is secondary: the desk is already attached when this runs, so a
   * slow pooler only leaves the counts blank — it never re-locks the session.
   */
  const loadTelemetry = useCallback(async () => {
    const timeout = { ms: 15_000, reason: "Telemetry timed out after 15 seconds" };
    const [telemetryRes, tenantsRes] = await Promise.allSettled([
      masterDeskFetch("/api/master/telemetry", {}, timeout),
      masterDeskFetch("/api/master/tenants", {}, timeout),
    ]);
    const ok = (r: PromiseSettledResult<Response>) => (r.status === "fulfilled" ? r.value : null);
    const telemetry = ok(telemetryRes);
    const tenants = ok(tenantsRes);
    const denied = [telemetry, tenants].find((res) => res && (res.status === 401 || res.status === 403));
    if (denied) {
      if (hasStoredMasterBypassKey()) {
        setNumbers((prev) => ({
          ...prev,
          note: "Session attached. Telemetry auth is slow or offline — counts may stay blank until refresh.",
          sessionError: "",
        }));
        return;
      }
      const message = await masterDeskError(denied);
      setPhase(denied.status === 401 ? "need-key" : "denied");
      setNumbers({ ...EMPTY, note: message, sessionError: message });
      return;
    }
    const next = { ...EMPTY, note: "" };
    if (telemetry?.ok) {
      const body = (await telemetry.json().catch(() => ({}))) as {
        leadsLast24h?: number;
        leadsByState?: { state: string; count: number }[];
        trials?: number;
        creditSpend?: number;
      };
      next.leads = Number(body.leadsLast24h ?? 0);
      next.states = Array.isArray(body.leadsByState) ? body.leadsByState : [];
      if (typeof body.trials === "number") next.trials = body.trials;
      if (typeof body.creditSpend === "number") {
        next.creditCents = Math.round(body.creditSpend * 100);
        next.credits = CREDIT_CENTS > 0 ? Math.round(next.creditCents / CREDIT_CENTS) : 0;
      }
    }
    if (tenants?.ok) {
      const body = (await tenants.json().catch(() => ({}))) as { tenants?: TenantRow[]; creditSpendCents?: number };
      const rows = Array.isArray(body.tenants) ? body.tenants : [];
      next.tenants = rows;
      if (!telemetry?.ok) {
        next.trials = rows.filter((row) => row.subscriptionStatus === "trialing").length;
        next.creditCents = Number(body.creditSpendCents ?? 0);
        next.credits = CREDIT_CENTS > 0 ? Math.round(next.creditCents / CREDIT_CENTS) : 0;
      }
    }
    if (!telemetry?.ok && !tenants?.ok) {
      next.note = "Session attached. Telemetry is slow or offline — counts stay blank until refresh.";
    }
    setNumbers(next);
  }, []);

  const attachDeskSurface = useCallback(() => {
    setPhase("attached");
    setSection("leads");
    setNumbers({ ...EMPTY, note: "Session attached. Loading live counts…", sessionError: "" });
    void loadTelemetry().catch(() =>
      setNumbers((prev) => ({
        ...prev,
        note: "Session attached. Telemetry is slow — counts may stay blank until refresh.",
        sessionError: "",
      })),
    );
  }, [loadTelemetry]);

  const loadDesk = useCallback(async (claimKey?: string, unlock = false) => {
    const urlKey = claimKey?.trim() ?? "";
    const storedBypass = readMasterBypassKey().length >= MASTER_KEY_MIN;
    if (!urlKey.length && storedBypass) {
      setConfigured(true);
      attachDeskSurface();
      void fetchMasterSession()
        .then((session) => {
          setConfigured(session.configured);
          if (!session.attached && !hasStoredMasterBypassKey()) {
            setPhase("need-key");
            setNumbers({
              ...EMPTY,
              note: "Desk session expired. Re-attach with your master key.",
              sessionError: "",
            });
          }
        })
        .catch(() => undefined);
      return;
    }
    setPhase("loading");
    try {
      if (urlKey.length >= MASTER_KEY_MIN) {
        const claimed = await claimMasterSession(urlKey, { unlock });
        setConfigured(claimed.configured);
      } else {
        const session = await fetchMasterSession();
        setConfigured(session.configured);
        if (!session.attached) {
          setPhase("need-key");
          setNumbers({
            ...EMPTY,
            note: session.configured
              ? "Paste MASTER_ADMIN_BYPASS_KEY, or bookmark /master?unlock=<key> for one-click access."
              : "No bypass key in env yet. Sign in as a platform owner, or set MASTER_ADMIN_BYPASS_KEY.",
          });
          return;
        }
      }
      attachDeskSurface();
    } catch (err) {
      const message = err instanceof Error ? err.message : "The desk is offline.";
      setPhase("need-key");
      setNumbers({
        ...EMPTY,
        note: message,
        sessionError: message,
      });
    }
  }, [attachDeskSurface]);

  const attachFromSettings = useCallback(async () => {
    const key = settingsKeyDraft.trim();
    if (key.length < MASTER_KEY_MIN) return;
    setSettingsAttachBusy(true);
    setSettingsAttachStatus("");
    try {
      await attachMasterSessionCookieOnly(key);
      setSettingsAttachStatus("Connected");
      setSettingsKeyDraft("");
      setConfigured(true);
      attachDeskSurface();
    } catch (err) {
      setSettingsAttachStatus(err instanceof Error ? err.message : "Attach failed.");
    } finally {
      setSettingsAttachBusy(false);
    }
  }, [settingsKeyDraft, attachDeskSurface]);

  useMasterSessionClaim(loadDesk);

  useVisibleInterval(() => {
    if (phase === "attached") void loadTelemetry();
  }, 60_000);

  const margin = exposureOf(numbers);
  const live = phase === "attached";
  const blocked = !live;

  return (
    <div className="axiom-master-desk relative min-h-dvh bg-[#050507] text-white">
      <PageVisibilityMediaGuard />
      <AxiomSpaceOrbitCanvas anchor={null} />
      <div className="relative z-10 mx-auto min-h-dvh max-w-[1400px] px-4 py-6 pb-28 sm:px-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.32em] text-[#00ffcc]">Axiom</p>
            <p className="mt-1 font-mono text-xs text-white/50">Master desk</p>
          </div>
          <button
            type="button"
            onClick={() => setGuideModePersist(!guideMode)}
            className={`rounded-full border px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.14em] ${
              guideMode
                ? "border-[#FFE500]/50 bg-[#FFE500]/15 text-[#FFE500]"
                : "border-white/15 text-white/45"
            }`}
          >
            Guide Mode: {guideMode ? "ON" : "OFF"}
          </button>
        </div>
        <nav className="axiom-master-nav mt-6" aria-label="Master sections">
          {NAV.map((item) => (
            <button
              key={item.id}
              type="button"
              data-copilot-target={`master-tab-${item.id}`}
              onClick={() => setSection(item.id)}
              className={`shrink-0 rounded-full border px-3 py-2 font-mono text-[10px] uppercase tracking-[0.14em] sm:text-[11px] ${
                section === item.id ? "border-[#00ffcc] bg-[#00ffcc]/10 text-[#00ffcc]" : "border-white/15 text-white/55 hover:bg-white/5 hover:text-white"
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <MasterCopilotBanner
          attached={live}
          guideMode={guideMode}
          refreshToken={deskRefreshToken}
          onNavigate={navigateCopilotTarget}
          onSpotlight={(id) => setSpotlightTarget(id)}
          onUnlockMasterSession={focusMasterSessionUnlock}
          onRefreshed={() => {
            setDeskRefreshToken((n) => n + 1);
            router.refresh();
          }}
        />

        <AutopilotSwitchesCard attached={live} guideMode={guideMode} />
        <PlatformGuardrailsCard attached={live} guideMode={guideMode} />

        <main className="min-w-0">
          <header className="mb-6">
            <p className="font-mono text-[10px] uppercase tracking-[0.28em] text-[#ffb020]">
              {phase === "attached" ? "Live desk" : phase === "loading" ? "Attaching session" : "Session required"}
            </p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight">{NAV.find((item) => item.id === section)?.label}</h1>
            {numbers.note ? <p className="mt-2 max-w-xl text-sm text-white/55">{numbers.note}</p> : null}
          </header>

          {phase === "need-key" || phase === "denied" ? (
            <form
              autoComplete="off"
              data-copilot-target="master-session-attach"
              className="mb-6 grid gap-3 rounded-2xl border border-[#FFE500]/30 bg-white/[0.04] p-4 sm:grid-cols-[1fr_auto]"
              onSubmit={(event) => {
                event.preventDefault();
                const key = keyDraft.trim();
                if (key.length < MASTER_KEY_MIN) return;
                setAttachBusy(true);
                void loadDesk(key)
                  .catch(() => undefined)
                  .finally(() => {
                    setAttachBusy(false);
                    setKeyDraft("");
                  });
              }}
            >
              <label className="grid gap-1">
                <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#FFE500]">Master session</span>
                <MasterKeyInput
                  value={keyDraft}
                  onChange={setKeyDraft}
                  placeholder={configured ? "MASTER_ADMIN_BYPASS_KEY" : `Owner key (${MASTER_KEY_MIN}+ characters)`}
                />
              </label>
              <button
                type="submit"
                disabled={attachBusy || keyDraft.trim().length < MASTER_KEY_MIN}
                className="self-end rounded-lg border border-[#00ffcc]/50 px-4 py-2 font-mono text-[10px] uppercase tracking-[0.14em] text-[#00ffcc] disabled:opacity-40"
              >
                {attachBusy ? "Attaching…" : "Attach desk"}
              </button>
            </form>
          ) : null}

          {live ? (
            <p
              data-copilot-target="master-session-attach"
              className="mb-4 font-mono text-[10px] uppercase tracking-[0.16em] text-[#00ffcc]"
            >
              Master session attached — live controls unlocked
            </p>
          ) : null}

          {section === "command" ? (
            <>
              {/* Daily Outreach & Hero Upgrade Cockpit: Executive Summary + 4 steps (Step 4 holds the 3-button safety bar). */}
              <DailyCockpit attached={live} />
              <MasterCommandConsole attached={live} />
            </>
          ) : null}

          {section === "command" || section === "queue" ? <ContentDraftQueue attached={live} /> : null}

          {section === "command" || section === "queue" || section === "growth" ? (
            <>
              <SocialTokenHealthStrip attached={live} />
              <AutopilotApprovalQueue attached={live} />
            </>
          ) : null}

          {section === "command" || section === "margin" ? (
            <>
              <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <Metric label="Today's $1 trials" value={live ? String(numbers.trials) : "—"} detail={live ? money(margin.revenueCents) : "Waiting on the desk session"} />
                <Metric label="Net profit (post-API)" value={live ? money(margin.netCents) : "—"} detail="Trial dollars minus credit cost" />
                <Metric label="AI credit consumption" value={live ? String(numbers.credits) : "—"} detail={live ? `${money(margin.creditCents)} at ${money(CREDIT_CENTS)} each` : "Waiting on the desk session"} />
                <ActiveLeadsCard initialLeads={live ? numbers.leads : null} blocked={blocked} />
              </section>
              <MarginGuard margin={margin} blocked={blocked} />
              <MarginProtectionCard />
              <GrowthTreasuryCard attached={live} />
              <MasterWatchdogCard attached={live} />
            </>
          ) : null}

          {section === "growth" ? <GrowthTreasuryCard attached={live} /> : null}

          {section === "command" ? (
            <>
              <FieldDispatcher leads={numbers.leads} sweep={sweep} blocked={blocked} sessionError={numbers.sessionError} />
              <Panel title="Companion telemetry pulse">
                <p className="text-sm text-white/65">
                  Live hue:{" "}
                  <span className="font-mono uppercase tracking-[0.16em] text-[#00f2fe]">{telemetry.status}</span>
                  {telemetry.source ? (
                    <span className="text-white/45"> · {telemetry.source}</span>
                  ) : null}
                </p>
                <p className="mt-2 text-xs text-white/45">
                  Stripe trials light emerald. Twilio delivery failures go crimson. Window is the last 5 minutes.
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  {(
                    [
                      { id: "good" as const, label: "Test Green Pulse", tone: "border-emerald-400/50 text-emerald-300" },
                      { id: "warning" as const, label: "Test Amber Pulse", tone: "border-amber-400/50 text-amber-300" },
                      { id: "alert" as const, label: "Test Red Pulse", tone: "border-[#ff2a3d]/55 text-[#ff6b7a]" },
                    ] as const
                  ).map((btn) => (
                    <button
                      key={btn.id}
                      type="button"
                      disabled={pulsing !== null || blocked}
                      onClick={() => {
                        setPulsing(btn.id);
                        setPulseNote("");
                        void telemetry
                          .pulseTest(btn.id)
                          .then(() => setPulseNote(`${btn.label} sent.`))
                          .catch((err) =>
                            setPulseNote(err instanceof Error ? err.message : "Pulse failed"),
                          )
                          .finally(() => setPulsing(null));
                      }}
                      className={`rounded-lg border px-3 py-2 font-mono text-[10px] uppercase tracking-[0.14em] disabled:opacity-40 ${btn.tone}`}
                    >
                      {pulsing === btn.id ? "Pulsing…" : btn.label}
                    </button>
                  ))}
                </div>
                {pulseNote ? <p className="mt-3 font-mono text-[11px] text-white/55">{pulseNote}</p> : null}
              </Panel>
            </>
          ) : null}

          {section === "studio" ? (
            <>
              <AxiomBrandAutopilotWorkspace attached={live} />
              <AutopilotCollageStudio attached={live} />
              <Panel title="Owner hero uploads">
                <p className="text-sm text-white/70">
                  Client shops upload a hero clip and proof-of-work photos from{" "}
                  <span className="font-mono text-white/80">/[slug]/admin</span>. This desk does not expose
                  companion-face customizers on tenant surfaces.
                </p>
              </Panel>
            </>
          ) : null}

          {section === "leads" ? <DatasetBrowser attached={live} /> : null}

          {section === "trials" ? (
            <Panel title="Stripe trials at $1" dataCopilotTarget="stripe-trials-panel">
              {numbers.tenants.filter((row) => row.subscriptionStatus === "trialing").length === 0 ? (
                <p className="text-sm text-white/60">No trialing shops on the desk response.</p>
              ) : (
                <ul className="grid gap-2">
                  {numbers.tenants
                    .filter((row) => row.subscriptionStatus === "trialing")
                    .map((row) => (
                      <li key={row.slug} className="flex items-center justify-between gap-3 text-sm">
                        <span>{row.name}</span>
                        <span className="font-mono text-[11px] text-white/50">{row.niche}</span>
                      </li>
                    ))}
                </ul>
              )}
            </Panel>
          ) : null}

          {section === "settings" ? (
            <Panel title="System settings">
              <p className="text-sm text-white/70">
                Outreach stays in simulation unless the server is set to live. This desk does not store keys in the browser.
              </p>
              {!live ? (
                <div
                  data-copilot-target="master-session-attach"
                  className="mt-5 rounded-2xl border border-[#FFE500]/35 bg-black/40 p-4"
                >
                  <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#FFE500]">Master session unlock</p>
                  <p className="mt-2 text-sm text-white/60">
                    Paste your server <span className="font-mono text-white/75">MASTER_ADMIN_BYPASS_KEY</span>. We set an
                    HttpOnly cookie only — nothing is saved to local or session storage.
                  </p>
                  <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto]">
                    <label className="grid gap-1">
                      <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-white/45">Bypass key</span>
                      <MasterKeyInput
                        id="master-session-unlock-input"
                        value={settingsKeyDraft}
                        onChange={setSettingsKeyDraft}
                        placeholder={configured ? "MASTER_ADMIN_BYPASS_KEY" : `Owner key (${MASTER_KEY_MIN}+ characters)`}
                      />
                    </label>
                    <button
                      type="button"
                      disabled={settingsAttachBusy || settingsKeyDraft.trim().length < MASTER_KEY_MIN}
                      onClick={() => void attachFromSettings()}
                      className="self-end rounded-lg border border-[#00ffcc]/50 bg-[#00ffcc]/10 px-4 py-2 font-mono text-[10px] uppercase tracking-[0.14em] text-[#00ffcc] disabled:opacity-40"
                    >
                      {settingsAttachBusy ? "Attaching…" : "Attach & Unlock Desk"}
                    </button>
                  </div>
                  {live || settingsAttachStatus === "Connected" ? (
                    <p className="mt-3 font-mono text-[11px] uppercase tracking-[0.14em] text-[#00ffcc]">Connected</p>
                  ) : settingsAttachStatus ? (
                    <p className="mt-3 text-sm text-[#ff8a95]">{settingsAttachStatus}</p>
                  ) : null}
                </div>
              ) : (
                <p className="mt-3 font-mono text-[11px] uppercase tracking-[0.16em] text-[#00ffcc]">Connected</p>
              )}
              <p className="mt-4 font-mono text-[11px] uppercase tracking-[0.16em] text-[#ffb020]">Simulation lock on</p>
            </Panel>
          ) : null}
        </main>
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

function Metric({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <article className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 backdrop-blur-xl">
      <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-white/45">{label}</p>
      <p className="mt-3 font-mono text-2xl text-[#00ffcc]">{value}</p>
      <p className="mt-2 text-xs text-white/50">{detail}</p>
    </article>
  );
}

function Panel({
  title,
  children,
  dataCopilotTarget,
}: {
  title: string;
  children: ReactNode;
  dataCopilotTarget?: string;
}) {
  return (
    <section
      data-copilot-target={dataCopilotTarget}
      className="mt-4 rounded-2xl border border-white/10 bg-white/[0.04] p-5 backdrop-blur-xl"
    >
      <h2 className="font-mono text-[11px] uppercase tracking-[0.18em] text-white/50">{title}</h2>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function FieldDispatcher({ leads, sweep, blocked, sessionError }: { leads: number; sweep: string; blocked: boolean; sessionError: string }) {
  return (
    <section className="mt-4 rounded-2xl border border-white/10 bg-white/[0.04] p-5 backdrop-blur-xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-mono text-[11px] uppercase tracking-[0.18em] text-white/50">Autonomous AI Field Dispatcher</h2>
        <span className="rounded-full border border-[#ffb020]/50 px-3 py-1 font-mono text-[10px] uppercase tracking-[0.16em] text-[#ffb020]">
          Simulation
        </span>
      </div>
      <p className="mt-3 max-w-2xl text-sm text-white/70">
        Inbound SMS and new bookings wait here. The dispatcher keeps them on the desk and speaks through the assistant in the corner.
      </p>
      <p className="mt-3 font-mono text-[11px] text-white/45">
        {blocked ? sessionError || "Waiting on the desk session" : `${leads} inbound in the last day · ${sweep}`}
      </p>
    </section>
  );
}

function MarginGuard({ margin, blocked }: { margin: ReturnType<typeof exposureOf>; blocked: boolean }) {
  return (
    <section className="mt-4 rounded-2xl border border-white/10 bg-white/[0.04] p-5 backdrop-blur-xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-mono text-[11px] uppercase tracking-[0.18em] text-white/50">Margin protection</h2>
          <p className="mt-2 text-sm text-white/70">Credit spend is capped by the $1 already collected. The bar is exposure divided by trial revenue.</p>
        </div>
        <span
          className={`rounded-full border px-3 py-1 font-mono text-[10px] uppercase tracking-[0.16em] ${
            blocked ? "border-[#ffb020]/60 text-[#ffb020]" : margin.covered ? "border-[#00ffcc]/50 text-[#00ffcc]" : "border-[#ff2a3d]/60 text-[#ff2a3d]"
          }`}
        >
          {blocked ? "Session required" : margin.covered ? "Zero negative balance" : "Exposure over trial cash"}
        </span>
      </div>
      <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-white/10">
        <div className="h-full rounded-full bg-[#00ffcc]" style={{ width: `${Math.round(margin.ratio * 100)}%` }} />
      </div>
      <p className="mt-3 font-mono text-[11px] text-white/45">
        {blocked ? "Credit exposure waits until the desk session answers." : `${money(margin.creditCents)} exposed · ${money(margin.revenueCents)} trial cash · net ${money(margin.netCents)}`}
      </p>
    </section>
  );
}

