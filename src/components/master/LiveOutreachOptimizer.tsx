"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { masterDeskFetch } from "@/lib/axiom/master-desk-client";
import type { TrickleRunProgress } from "@/lib/axiom/outreach-live-optimizer";

/**
 * Live Outreach Optimizer — strict 3-step safety sequence:
 *   1. Flip to Live   → POST /api/master/outreach/mode (env checks enforced server-side)
 *   2. Load Trickle   → POST /api/master/outreach/trickle/preflight (read-only, signed ticket)
 *   3. LIVE TO FIRE   → POST /api/master/outreach/trickle { ticket } (queues + releases sends)
 * The server enforces the same order: the queue processor releases trickle rows only
 * after Step 3, and Step 3 rejects calls without a fresh Step 2 ticket.
 */

type ModeLabel = "LIVE MODE" | "SIMULATION";

type WindowStatus = { open: boolean; reason: "open" | "weekend" | "outside_window"; nextOpenAt: string; label: string };

type ModeResponse = {
  ok: boolean;
  error?: string;
  missing?: string[];
  label?: ModeLabel;
  firing?: boolean;
  window?: WindowStatus;
  settings?: {
    outreachLiveMode: boolean;
    dailyTrickleCap: number;
    trickleIntervalMinutes: number;
    activeSequenceVariant: string;
    liveArmedAt: string | null;
    plumbingOnly?: boolean;
  };
  readiness?: { ready: boolean; missing: string[]; envModeLive: boolean };
  effectiveDailyCap?: number;
  dailyCapCeiling?: number;
};

type TrickleStatus = {
  pending: number;
  sentToday: number;
  failedToday: number;
  nextAt: string | null;
  lastSentAt: string | null;
  secondsToNext: number | null;
  touch1Today: number;
  /** Server-derived from the fire stamp, so the bar survives a /master reload mid-drip. */
  run?: TrickleRunProgress | null;
};

type Preflight = {
  ready: boolean;
  blockers: string[];
  batchSize: number;
  requested: number;
  intervalMinutes: number;
  dailyCap: number;
  capLeft: number;
  alreadyQueued: number;
  spanMinutes: number;
  window: WindowStatus;
  excluded: { reserved555: number; noChannel: number; optedOut: number; quarantined: number };
  ticket: string | null;
  ticketExpiresAt: string | null;
  ticketTtlMs?: number;
};

type FeedEvent = {
  id: string;
  leadId: string;
  businessName: string;
  niche: string;
  channel: string;
  variantKey: string;
  eventType: string;
  payloadSnippet: string;
  createdAt: string;
};

const EVENT_POLL_MS = 4_000;
const TRICKLE_POLL_MS = 6_000;
const FEED_MAX = 80;

/** The three env checks Step 1 requires, keyed by the name the server reports in `missing`. */
const STEP1_CHECKS = [
  { key: "OUTREACH_MODE=live", label: "OUTREACH_MODE=live" },
  { key: "RESEND_API_KEY", label: "RESEND_API_KEY" },
  { key: "NEXT_PUBLIC_APP_URL", label: "NEXT_PUBLIC_APP_URL" },
] as const;

const EVENT_STYLE: Record<string, { label: string; tone: string }> = {
  sent: { label: "SENT", tone: "text-white/70 border-white/20" },
  delivered: { label: "DELIVERED", tone: "text-[#00ffcc] border-[#00ffcc]/40" },
  opened: { label: "OPENED", tone: "text-[#00ffcc] border-[#00ffcc]/40" },
  clicked_demo: { label: "CLICKED DEMO", tone: "text-[#FFE500] border-[#FFE500]/50" },
  called_demo: { label: "CALLED DEMO", tone: "text-[#FFE500] border-[#FFE500]/50" },
  replied: { label: "REPLIED", tone: "text-[#39ff88] border-[#39ff88]/50" },
  unlocked_1_dollar: { label: "$1 UNLOCK", tone: "text-[#050507] bg-[#FFE500] border-[#FFE500]" },
  bounced: { label: "BOUNCED", tone: "text-[#ff2a3d] border-[#ff2a3d]/50" },
  unsubscribed: { label: "UNSUBSCRIBED", tone: "text-[#ff8a3d] border-[#ff8a3d]/50" },
};

function formatCountdown(seconds: number | null): string {
  if (seconds == null) return "—";
  if (seconds <= 0) return "due now";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = String(seconds % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/** Warm-up: 1–20 approved leads per run (the server also caps the day at 20). */
const clampBatch = (raw: string) => Math.min(20, Math.max(1, Math.round(Number(raw)) || 20));

function timeOf(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" });
}

export function LiveOutreachOptimizer({ attached }: { attached: boolean }) {
  const [mode, setMode] = useState<ModeResponse | null>(null);
  const [modeBusy, setModeBusy] = useState(false);
  const [step1Error, setStep1Error] = useState<string[]>([]);
  const [trickle, setTrickle] = useState<TrickleStatus | null>(null);
  // Raw text so the operator can type "15" without each keystroke clamping.
  const [batchDraft, setBatchDraft] = useState("20");
  const batchSize = clampBatch(batchDraft);
  const [preflight, setPreflight] = useState<Preflight | null>(null);
  /** Ticket expiry on this browser's clock (receipt + TTL), immune to client/server skew. */
  const [ticketDeadline, setTicketDeadline] = useState(0);
  const [preflightBusy, setPreflightBusy] = useState(false);
  const [preflightError, setPreflightError] = useState("");
  const [fireBusy, setFireBusy] = useState(false);
  const [events, setEvents] = useState<FeedEvent[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [note, setNote] = useState("");
  const [capDraft, setCapDraft] = useState("");
  const [settingsBusy, setSettingsBusy] = useState(false);
  const [settingsError, setSettingsError] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const sinceRef = useRef<string | null>(null);
  /** Bumped on every arm/disarm/fire so polls that started earlier can't roll the UI back. */
  const modeEpochRef = useRef(0);

  const live = mode?.label === "LIVE MODE";
  const firing = live && mode?.firing === true;
  const armedAt = mode?.settings?.liveArmedAt ?? null;

  // ---- Step gating (UI mirror of the server-side rules) ---------------------
  const ticketSecondsLeft = preflight?.ticket && ticketDeadline ? Math.max(0, Math.ceil((ticketDeadline - now) / 1000)) : 0;
  const step1Live = live;
  const step2Loaded = step1Live && !!preflight?.ready && !!preflight.ticket && ticketSecondsLeft > 0;
  const step3Unlocked = step1Live && step2Loaded && !firing;

  // Any drop out of LIVE MODE, or a re-arm, invalidates a loaded trickle.
  const armedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!live || armedRef.current !== armedAt) {
      setPreflight(null);
      setPreflightError("");
    }
    armedRef.current = live ? armedAt : null;
  }, [live, armedAt]);

  const loadMode = useCallback(async () => {
    try {
      const res = await masterDeskFetch("/api/master/outreach/mode");
      const data = (await res.json()) as ModeResponse;
      setMode(data);
    } catch {
      setNote("Mode check failed — desk offline?");
    }
  }, []);

  const loadTrickle = useCallback(async () => {
    const epoch = modeEpochRef.current;
    try {
      const res = await masterDeskFetch("/api/master/outreach/trickle");
      if (!res.ok || epoch !== modeEpochRef.current) return;
      const data = (await res.json()) as {
        status?: TrickleStatus;
        label?: ModeLabel;
        firing?: boolean;
        window?: WindowStatus;
      };
      if (epoch !== modeEpochRef.current) return;
      if (data.status) setTrickle(data.status);
      setMode((prev) => {
        if (!prev) return prev;
        const next = { ...prev };
        let changed = false;
        if (data.label && prev.label !== data.label) {
          next.label = data.label;
          changed = true;
        }
        if (typeof data.firing === "boolean" && prev.firing !== data.firing) {
          next.firing = data.firing;
          changed = true;
        }
        if (data.window && prev.window?.label !== data.window.label) {
          next.window = data.window;
          changed = true;
        }
        return changed ? next : prev;
      });
    } catch {
      /* next poll retries */
    }
  }, []);

  const loadEvents = useCallback(async () => {
    try {
      const qs = sinceRef.current ? `?since=${encodeURIComponent(sinceRef.current)}` : "";
      const res = await masterDeskFetch(`/api/master/outreach/events${qs}`);
      if (!res.ok) return;
      const data = (await res.json()) as { events?: FeedEvent[]; counts?: Record<string, number> };
      const incoming = data.events ?? [];
      if (incoming[0]) sinceRef.current = incoming[0].createdAt;
      if (incoming.length) {
        setEvents((prev) => {
          const seen = new Set(prev.map((e) => e.id));
          return [...incoming.filter((e) => !seen.has(e.id)), ...prev].slice(0, FEED_MAX);
        });
      }
      if (data.counts) setCounts(data.counts);
    } catch {
      /* next poll retries */
    }
  }, []);

  useEffect(() => {
    if (!attached) return;
    void loadMode();
    void loadTrickle();
    void loadEvents();
    const feed = setInterval(() => {
      if (document.visibilityState === "visible") void loadEvents();
    }, EVENT_POLL_MS);
    const queue = setInterval(() => {
      if (document.visibilityState === "visible") void loadTrickle();
    }, TRICKLE_POLL_MS);
    const clock = setInterval(() => setNow(Date.now()), 1_000);
    return () => {
      clearInterval(feed);
      clearInterval(queue);
      clearInterval(clock);
    };
  }, [attached, loadMode, loadTrickle, loadEvents]);

  // ---- Step 1 ---------------------------------------------------------------
  async function setLive(nextLive: boolean) {
    if (modeBusy) return;
    if (nextLive && !window.confirm("Flip to LIVE MODE? Nothing sends until you Load Trickle and press LIVE TO FIRE.")) return;
    setModeBusy(true);
    setNote("");
    setStep1Error([]);
    try {
      const res = await masterDeskFetch("/api/master/outreach/mode", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ live: nextLive }),
      });
      const data = (await res.json()) as ModeResponse;
      if (!res.ok || !data.ok) {
        const reason = data.error?.replace(/\.$/, "");
        setStep1Error(data.missing?.length ? data.missing : [reason || `Mode request failed (${res.status})`]);
        await loadMode();
        return;
      }
      modeEpochRef.current += 1;
      setMode(data);
      if (!nextLive) setNote("Back in SIMULATION — trickle paused, follow-ups parked. Nothing will send.");
      void loadTrickle();
    } catch {
      setStep1Error(["Mode toggle failed — desk offline?"]);
    } finally {
      setModeBusy(false);
    }
  }

  // ---- Trickle rules (cap + plumbing-only; never touches the live arm) -------
  const capCeiling = mode?.dailyCapCeiling ?? 20;
  const effectiveCap = mode?.effectiveDailyCap ?? Math.min(capCeiling, mode?.settings?.dailyTrickleCap ?? capCeiling);
  const plumbingOnly = mode?.settings?.plumbingOnly !== false;
  useEffect(() => {
    if (mode?.effectiveDailyCap != null) setCapDraft(String(mode.effectiveDailyCap));
  }, [mode?.effectiveDailyCap]);
  const capDraftValue = Math.min(capCeiling, Math.max(0, Math.round(Number(capDraft)) || 0));

  async function saveSettings(patch: { dailyTrickleCap?: number; plumbingOnly?: boolean }) {
    if (settingsBusy) return;
    setSettingsBusy(true);
    setSettingsError("");
    try {
      const res = await masterDeskFetch("/api/master/outreach/mode", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(patch),
      });
      const data = (await res.json()) as ModeResponse;
      if (!res.ok || !data.ok) {
        setSettingsError(data.error || `Save failed (${res.status})`);
        return;
      }
      modeEpochRef.current += 1;
      setMode(data);
      // A loaded ticket was signed against the old rules.
      setPreflight(null);
    } catch {
      setSettingsError("Save failed — desk offline?");
    } finally {
      setSettingsBusy(false);
    }
  }

  // ---- Step 2 ---------------------------------------------------------------
  async function loadPreflight() {
    if (!step1Live || preflightBusy) return;
    setPreflightBusy(true);
    setPreflight(null);
    setPreflightError("");
    setNote("");
    setBatchDraft(String(batchSize));
    try {
      const res = await masterDeskFetch("/api/master/outreach/trickle/preflight", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ size: batchSize }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string; preflight?: Preflight };
      if (!res.ok || !data.ok || !data.preflight) {
        setPreflightError(data.error || `Preflight failed (${res.status})`);
        if (res.status === 409) void loadMode();
        return;
      }
      const p = data.preflight;
      const ttl = p.ticketTtlMs ?? (p.ticketExpiresAt ? Date.parse(p.ticketExpiresAt) - Date.now() : 0);
      setTicketDeadline(p.ticket && ttl > 0 ? Date.now() + ttl : 0);
      setNow(Date.now());
      setPreflight(p);
      if (!data.preflight.ready) setPreflightError(data.preflight.blockers.join(" ") || "Trickle not loadable.");
    } catch {
      setPreflightError("Preflight failed — desk offline?");
    } finally {
      setPreflightBusy(false);
    }
  }

  // ---- Step 3 ---------------------------------------------------------------
  async function fire() {
    if (!step3Unlocked || fireBusy || !preflight?.ticket) return;
    const holdNote = preflight.window.open ? "" : `\n\n${preflight.window.label}.`;
    if (
      !window.confirm(
        `LIVE TO FIRE: send real outreach to ${preflight.batchSize} prospects, one every ${preflight.intervalMinutes} min?${holdNote}`,
      )
    ) {
      return;
    }
    setFireBusy(true);
    setNote("");
    try {
      const res = await masterDeskFetch("/api/master/outreach/trickle", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ticket: preflight.ticket }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        queued?: number;
        followUps?: number;
        intervalMinutes?: number;
        status?: TrickleStatus;
        firing?: boolean;
      };
      if (!res.ok || !data.ok) {
        setNote(data.error || `Fire failed (${res.status})`);
        // Expired / re-armed / changed tickets: force a fresh Step 2.
        if (res.status === 428 || res.status === 409) setPreflight(null);
        void loadMode();
        return;
      }
      modeEpochRef.current += 1;
      if (data.status) setTrickle(data.status);
      setPreflight(null);
      setMode((prev) => (prev ? { ...prev, firing: data.firing ?? true } : prev));
      setNote(
        `Firing: ${data.queued ?? 0} leads queued · Touch 1 every ${data.intervalMinutes ?? preflight.intervalMinutes}m · ${data.followUps ?? 0} follow-ups scheduled`,
      );
    } catch {
      setNote("Fire failed — desk offline?");
    } finally {
      setFireBusy(false);
    }
  }

  const cap = effectiveCap;
  const interval = mode?.settings?.trickleIntervalMinutes ?? 8;
  const capLeft = Math.max(0, cap - (trickle?.touch1Today ?? 0));
  const windowStatus = preflight?.window ?? mode?.window ?? null;
  const missing = mode?.readiness?.missing ?? [];
  // The scheduler also holds a trickle row until lastSentAt + interval (rows bunch after a
  // quiet-hours hold), so the real next send is the later of the two.
  const nextDueMs = trickle?.nextAt ? Date.parse(trickle.nextAt) : NaN;
  const lastSentMs = trickle?.lastSentAt ? Date.parse(trickle.lastSentAt) : NaN;
  const nextSendMs = Number.isFinite(lastSentMs) ? Math.max(nextDueMs, lastSentMs + interval * 60_000) : nextDueMs;
  const secondsToNext = Number.isFinite(nextSendMs) ? Math.max(0, Math.ceil((nextSendMs - now) / 1000)) : null;
  const windowHeld = windowStatus != null && !windowStatus.open;
  // Run progress comes from the server (fire stamp + queue), so it survives a page reload
  // and the Pacific day rollover (sentToday resets at midnight; the run does not).
  const run = trickle?.run ?? null;
  const dripTotal = run?.total ?? 0;
  const dripSent = run ? Math.min(dripTotal, run.released) : 0;
  const dripPct = run?.pct ?? 0;
  const dripDone = trickle != null && trickle.pending === 0;

  return (
    <section className="mt-4 rounded-2xl border border-[#00ffcc]/25 bg-[#050507] p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#00ffcc]">Live outreach optimizer</p>
          <h2 className="mt-1 text-lg font-semibold text-white">Flip live, load the trickle, then fire.</h2>
        </div>
        {attached ? <ModeBadge live={live} firing={firing} /> : null}
      </div>

      {!attached ? (
        <p className="mt-3 text-sm text-white/50">Attach the master session to control live outreach.</p>
      ) : (
        <>
          <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3">
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#00ffcc]">Trickle rules</p>
            <label className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.12em] text-white/55">
              Daily cap
              <input
                type="number"
                min={0}
                max={capCeiling}
                inputMode="numeric"
                value={capDraft}
                disabled={!mode || settingsBusy}
                onChange={(event) => setCapDraft(event.target.value)}
                onBlur={() => setCapDraft(String(capDraftValue))}
                className="min-h-10 w-16 rounded-md border border-white/15 bg-black/40 px-2 text-sm text-white disabled:opacity-40"
              />
              <span className="normal-case tracking-normal text-white/35">/ {capCeiling} warm-up max</span>
            </label>
            <button
              type="button"
              disabled={!mode || settingsBusy || capDraftValue === effectiveCap}
              onClick={() => void saveSettings({ dailyTrickleCap: capDraftValue })}
              className="min-h-10 rounded-lg border border-[#00ffcc]/70 bg-[#00ffcc]/10 px-3 font-mono text-[11px] uppercase tracking-[0.14em] text-[#00ffcc] disabled:border-white/15 disabled:bg-transparent disabled:text-white/30"
            >
              Save cap
            </button>
            <button
              type="button"
              role="switch"
              aria-checked={plumbingOnly}
              disabled={!mode || settingsBusy}
              onClick={() => void saveSettings({ plumbingOnly: !plumbingOnly })}
              className={
                plumbingOnly
                  ? "min-h-10 rounded-lg border border-[#00ffcc] bg-[#00ffcc]/10 px-3 font-mono text-[11px] uppercase tracking-[0.14em] text-[#00ffcc] disabled:opacity-50"
                  : "min-h-10 rounded-lg border border-white/20 bg-transparent px-3 font-mono text-[11px] uppercase tracking-[0.14em] text-white/60 disabled:opacity-50"
              }
            >
              Plumbing only · {plumbingOnly ? "On" : "Off"}
            </button>
            <p className="text-[11px] text-white/40">Suppression (replied, bounced, unsubscribed) is checked before every send.</p>
            {settingsError ? (
              <p role="alert" className="w-full text-xs text-[#ff2a3d]">
                {settingsError}
              </p>
            ) : null}
          </div>

          <ol className="mt-4 grid gap-3 lg:grid-cols-3" aria-label="Live trickle safety sequence">
            {/* ---------------- Step 1 ---------------- */}
            <StepCard n={1} title="Flip to Live" state={step1Live ? "done" : "active"}>
              <ul className="space-y-1">
                {STEP1_CHECKS.map((check) => {
                  const ok = mode?.readiness ? !missing.includes(check.key) : null;
                  return (
                    <li key={check.key} className="flex items-center gap-2 font-mono text-[10px] tracking-[0.08em]">
                      <span
                        aria-hidden
                        className={
                          ok == null
                            ? "h-1.5 w-1.5 rounded-full bg-white/25"
                            : ok
                              ? "h-1.5 w-1.5 rounded-full bg-[#00ffcc]"
                              : "h-1.5 w-1.5 rounded-full bg-[#ff2a3d]"
                        }
                      />
                      <span className={ok === false ? "text-[#ff2a3d]" : "text-white/60"}>{check.label}</span>
                      <span className="ml-auto text-white/35">{ok == null ? "…" : ok ? "PASS" : "MISSING"}</span>
                    </li>
                  );
                })}
              </ul>
              {step1Error.length ? (
                <p role="alert" className="mt-2 text-xs text-[#ff2a3d]">
                  Cannot arm: {step1Error.join(" · ")}. Steps 2 and 3 stay locked.
                </p>
              ) : null}
              <button
                type="button"
                role="switch"
                aria-checked={live}
                disabled={modeBusy || !mode}
                onClick={() => void setLive(!live)}
                className={
                  live
                    ? "mt-3 min-h-10 w-full rounded-lg border border-[#00ffcc] bg-[#00ffcc]/10 px-4 font-mono text-[11px] uppercase tracking-[0.14em] text-[#00ffcc] shadow-[0_0_14px_rgba(0,255,204,0.35)] disabled:opacity-50"
                    : "mt-3 min-h-10 w-full rounded-lg border border-[#FFE500]/70 bg-[#FFE500]/10 px-4 font-mono text-[11px] uppercase tracking-[0.14em] text-[#FFE500] disabled:opacity-50"
                }
              >
                {modeBusy ? "Checking…" : live ? "LIVE · flip back to simulation" : "Flip to Live"}
              </button>
            </StepCard>

            {/* ---------------- Step 2 ---------------- */}
            <StepCard
              n={2}
              title="Load Trickle"
              state={!step1Live ? "locked" : step2Loaded ? "done" : firing ? "done" : "active"}
              lockedHint="Unlocks after Step 1 is LIVE."
            >
              <div className="flex items-center gap-2">
                <label className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.12em] text-white/55">
                  Size
                  <input
                    type="number"
                    min={1}
                    max={20}
                    inputMode="numeric"
                    value={batchDraft}
                    disabled={!step1Live || preflightBusy || firing}
                    onChange={(event) => {
                      setBatchDraft(event.target.value);
                      if (preflight && clampBatch(event.target.value) !== preflight.requested) setPreflight(null);
                    }}
                    onBlur={() => setBatchDraft(String(batchSize))}
                    className="min-h-10 w-16 rounded-md border border-white/15 bg-black/40 px-2 text-sm text-white disabled:opacity-40"
                  />
                </label>
                <button
                  type="button"
                  disabled={!step1Live || preflightBusy || firing}
                  onClick={() => void loadPreflight()}
                  className="min-h-10 flex-1 rounded-lg border border-[#00ffcc]/70 bg-[#00ffcc]/10 px-3 font-mono text-[11px] uppercase tracking-[0.14em] text-[#00ffcc] transition disabled:border-white/15 disabled:bg-transparent disabled:text-white/30"
                >
                  {preflightBusy ? (
                    <span className="inline-flex items-center gap-2">
                      <span aria-hidden className="h-3 w-3 animate-spin rounded-full border-2 border-[#00ffcc]/30 border-t-[#00ffcc]" />
                      Checking…
                    </span>
                  ) : step2Loaded ? (
                    "Reload"
                  ) : (
                    "Load Trickle"
                  )}
                </button>
              </div>

              {step2Loaded && preflight ? (
                <div
                  role="status"
                  className="mt-3 rounded-lg border border-[#39ff88] bg-[#39ff88]/10 px-3 py-2 shadow-[0_0_16px_rgba(57,255,136,0.4)]"
                >
                  <p className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.16em] text-[#39ff88]">
                    <span aria-hidden className="h-2 w-2 rounded-full bg-[#39ff88]" /> Trickle loaded
                  </p>
                  <p className="mt-1 text-sm text-white">
                    {preflight.batchSize} leads · every {preflight.intervalMinutes} min
                    <span className="text-white/45"> · ~{preflight.spanMinutes} min span</span>
                  </p>
                  <p className="mt-0.5 font-mono text-[10px] text-white/45">
                    {preflight.capLeft}/{preflight.dailyCap} cap left
                    {preflight.alreadyQueued ? ` · +${preflight.alreadyQueued} already queued` : ""} · ticket{" "}
                    <span className={`tabular-nums ${ticketSecondsLeft <= 60 ? "text-[#FFE500]" : ""}`}>
                      {formatCountdown(ticketSecondsLeft)}
                    </span>
                  </p>
                </div>
              ) : null}

              {preflight ? (
                <p className="mt-2 font-mono text-[10px] leading-relaxed text-white/45">
                  Excluded: {preflight.excluded.reserved555} × 555 · {preflight.excluded.optedOut} opted-out ·{" "}
                  {preflight.excluded.quarantined} quarantined · {preflight.excluded.noChannel} no contact
                </p>
              ) : null}

              {windowStatus ? (
                <p className={`mt-2 font-mono text-[10px] ${windowStatus.open ? "text-[#00ffcc]" : "text-[#FFE500]"}`}>
                  {windowStatus.label}
                </p>
              ) : null}

              {preflightError ? (
                <p role="alert" className="mt-2 text-xs text-[#ff2a3d]">
                  {preflightError}
                </p>
              ) : null}
              {preflight && !step2Loaded && preflight.ready && ticketSecondsLeft <= 0 ? (
                <p className="mt-2 text-xs text-[#FFE500]">Preflight expired — load again.</p>
              ) : null}
            </StepCard>

            {/* ---------------- Step 3 ---------------- */}
            <StepCard
              n={3}
              title="Live to Fire"
              state={firing ? "done" : step3Unlocked ? "active" : "locked"}
              lockedHint={!step1Live ? "Locked: Step 1 must be LIVE." : "Locked: Step 2 must show TRICKLE LOADED."}
            >
              {firing ? (
                <>
                  <p className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.16em] text-[#FFE500]">
                    <span aria-hidden className={`h-2 w-2 rounded-full bg-[#FFE500] ${dripDone ? "" : "animate-pulse"}`} />
                    {dripDone ? "Drip complete" : windowHeld ? "Drip held · outside window" : "Drip active"}
                  </p>
                  {dripTotal > 0 ? (
                    <>
                      <div
                        className="mt-2 h-2 overflow-hidden rounded-full bg-white/10"
                        role="progressbar"
                        aria-valuemin={0}
                        aria-valuemax={dripTotal}
                        aria-valuenow={dripSent}
                        aria-label="Trickle drip progress"
                      >
                        <div className="h-full bg-[#FFE500] transition-[width] duration-500" style={{ width: `${dripPct}%` }} />
                      </div>
                      <p className="mt-1 font-mono text-[10px] text-white/55">
                        {dripSent}/{dripTotal} Touch 1 released · every {interval} min
                      </p>
                    </>
                  ) : null}
                  <div className="mt-2 grid grid-cols-3 gap-2 text-center">
                    <Stat
                      label="Next send"
                      value={windowHeld && secondsToNext != null ? "held" : formatCountdown(secondsToNext)}
                      accent
                    />
                    <Stat label="Queued" value={trickle ? String(trickle.pending) : "—"} />
                    <Stat label="Sent today" value={trickle ? String(trickle.sentToday) : "—"} />
                  </div>
                  <p className="mt-2 text-[11px] text-white/45">
                    {capLeft} of {cap} daily slots left · quiet hours &amp; STOP enforced
                    {trickle?.failedToday ? ` · ${trickle.failedToday} failed today` : ""}
                  </p>
                  {windowHeld ? <p className="mt-1 font-mono text-[10px] text-[#FFE500]">{windowStatus.label}</p> : null}
                  <button
                    type="button"
                    disabled={modeBusy}
                    onClick={() => void setLive(false)}
                    className="mt-3 min-h-10 w-full rounded-lg border border-[#ff2a3d]/70 bg-[#ff2a3d]/10 px-4 font-mono text-[11px] uppercase tracking-[0.14em] text-[#ff2a3d] disabled:opacity-50"
                  >
                    {modeBusy ? "Pausing…" : "Pause · back to simulation"}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={!step3Unlocked || fireBusy}
                  onClick={() => void fire()}
                  aria-describedby="live-fire-hint"
                  className="min-h-14 w-full rounded-lg border-2 border-[#FFE500] bg-[#FFE500] px-4 font-mono text-sm font-bold uppercase tracking-[0.2em] text-[#050507] shadow-[0_0_24px_rgba(255,229,0,0.55)] transition hover:brightness-110 disabled:border-white/15 disabled:bg-transparent disabled:text-white/25 disabled:shadow-none disabled:hover:brightness-100"
                >
                  {fireBusy ? "Firing…" : step3Unlocked ? "LIVE TO FIRE" : "🔒 LIVE TO FIRE"}
                </button>
              )}
              <p id="live-fire-hint" className="mt-2 text-[11px] text-white/40">
                {firing
                  ? "Sends release one at a time at the loaded spacing."
                  : step3Unlocked
                    ? "Confirms and starts the paced trickle."
                    : "Nothing sends until Steps 1 and 2 are green."}
              </p>
            </StepCard>
          </ol>

          {note ? <p className="mt-3 text-xs text-[#FFE500]">{note}</p> : null}

          <div className="mt-3 rounded-xl border border-white/10 bg-white/[0.03] p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#00ffcc]">Live interaction feed</p>
              <span className="flex items-center gap-1 font-mono text-[9px] uppercase tracking-[0.14em] text-white/40">
                <span aria-hidden className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#00ffcc]" /> polling
              </span>
            </div>
            <div className="mt-2 flex flex-wrap gap-1">
              {Object.entries(counts).map(([type, n]) => (
                <span key={type} className="rounded border border-white/10 px-1.5 py-0.5 font-mono text-[9px] uppercase text-white/55">
                  {EVENT_STYLE[type]?.label ?? type} {n}
                </span>
              ))}
            </div>
            <ul className="mt-2 max-h-72 space-y-1.5 overflow-y-auto pr-1" aria-live="polite">
              {events.length === 0 ? (
                <li className="text-sm text-white/40">No prospect interactions yet today.</li>
              ) : (
                events.map((event) => {
                  const style = EVENT_STYLE[event.eventType] ?? { label: event.eventType, tone: "text-white/60 border-white/20" };
                  return (
                    <li key={event.id} className="flex items-start gap-2 rounded-md border border-white/5 bg-black/30 px-2 py-1.5">
                      <span className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[9px] tracking-[0.1em] ${style.tone}`}>
                        {style.label}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm text-white">
                          {event.businessName || event.leadId}
                          <span className="ml-1 text-xs text-white/40">
                            {[event.niche, event.channel, event.variantKey && `v:${event.variantKey}`].filter(Boolean).join(" · ")}
                          </span>
                        </p>
                        {event.payloadSnippet ? <p className="truncate text-xs text-white/45">{event.payloadSnippet}</p> : null}
                      </div>
                      <time className="shrink-0 font-mono text-[10px] text-white/35" dateTime={event.createdAt}>
                        {timeOf(event.createdAt)}
                      </time>
                    </li>
                  );
                })
              )}
            </ul>
          </div>
        </>
      )}
    </section>
  );
}

function ModeBadge({ live, firing }: { live: boolean; firing: boolean }) {
  const tone = firing
    ? "border-[#FFE500] bg-[#FFE500]/10 text-[#FFE500] shadow-[0_0_18px_rgba(255,229,0,0.5)]"
    : live
      ? "border-[#00ffcc] bg-[#00ffcc]/10 text-[#00ffcc] shadow-[0_0_18px_rgba(0,255,204,0.45)]"
      : "border-white/20 bg-white/[0.04] text-white/60";
  return (
    <span className={`flex items-center gap-2 rounded-full border px-4 py-2 font-mono text-[11px] uppercase tracking-[0.16em] ${tone}`}>
      <span
        aria-hidden
        className={`h-2 w-2 rounded-full ${firing ? "animate-pulse bg-[#FFE500]" : live ? "bg-[#00ffcc]" : "bg-white/40"}`}
      />
      {firing ? "FIRING" : live ? "LIVE MODE" : "SIMULATION"}
    </span>
  );
}

function StepCard({
  n,
  title,
  state,
  lockedHint,
  children,
}: {
  n: number;
  title: string;
  state: "locked" | "active" | "done";
  lockedHint?: string;
  children: React.ReactNode;
}) {
  const border =
    state === "done" ? "border-[#00ffcc]/50" : state === "active" ? "border-[#FFE500]/50" : "border-white/10";
  return (
    <li className={`relative rounded-xl border ${border} bg-white/[0.03] p-4`} aria-disabled={state === "locked"}>
      <div className="mb-3 flex items-center gap-2">
        <span
          className={`flex h-6 w-6 items-center justify-center rounded-full border font-mono text-[11px] ${
            state === "done"
              ? "border-[#00ffcc] bg-[#00ffcc] text-[#050507]"
              : state === "active"
                ? "border-[#FFE500] text-[#FFE500]"
                : "border-white/20 text-white/30"
          }`}
        >
          {state === "done" ? "✓" : n}
        </span>
        <p
          className={`font-mono text-[11px] uppercase tracking-[0.16em] ${
            state === "locked" ? "text-white/35" : state === "done" ? "text-[#00ffcc]" : "text-[#FFE500]"
          }`}
        >
          {title}
        </p>
        {state === "locked" ? <span className="ml-auto font-mono text-[9px] uppercase tracking-[0.14em] text-white/30">Locked</span> : null}
      </div>
      <div className={state === "locked" ? "opacity-50" : undefined}>{children}</div>
      {state === "locked" && lockedHint ? <p className="mt-2 text-[11px] text-white/40">{lockedHint}</p> : null}
    </li>
  );
}

function Stat({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="min-w-0 rounded-lg border border-white/10 bg-black/30 px-1.5 py-2">
      <p
        className={`truncate font-mono text-base tabular-nums lg:text-sm xl:text-base ${accent ? "text-[#00ffcc]" : "text-white"}`}
        title={value}
      >
        {value}
      </p>
      <p className="mt-0.5 truncate font-mono text-[9px] uppercase tracking-[0.1em] text-white/40">{label}</p>
    </div>
  );
}
