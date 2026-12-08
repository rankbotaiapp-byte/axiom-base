"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  buildIntervention,
  classifyIntent,
  classifyTap,
  decideIntervention,
  deriveFeatures,
  detectReversal,
  emptyLedger,
  pushEvent,
  resolveFunnelContext,
  resolveIntentConfig,
  sectionName,
  type FunnelContext,
  type Intervention,
  type IntentConfigInput,
  type IntentReading,
  type InterventionLedger,
  type TimelineEvent,
} from "@/lib/axiom/intent-timeline";

/** Elements inside the assist card never count as page behavior. */
export const INTENT_CARD_ATTR = "data-axiom-intent-card";

const TICK_MS = 1_000;
const SECTION_FLUSH_MS = 5_000;
const ACTIVITY_THROTTLE_MS = 1_500;
const FLICK_VELOCITY = -2_500; // px/s upward
const LEDGER_PREFIX = "axiom.intent.v1:";

export type IntentSignal = {
  type: "shown" | "dismissed" | "action" | "auto_hidden";
  state: Intervention["state"];
  context: FunnelContext;
  reasons: string[];
  action?: string;
};

export type UseIntentTimelineOptions = {
  /** Scope key for the per-session ledger (usually the shop slug). */
  scope: string;
  shop: { name: string; phone?: string; niche?: string };
  /** Pin the funnel context; otherwise it is resolved from urgency/behavior/season. */
  context?: FunnelContext | null;
  urgent?: boolean;
  /** True while a drawer/modal is open — interventions wait. */
  blocked?: boolean;
  config?: IntentConfigInput;
  debug?: boolean;
  onSignal?: (signal: IntentSignal) => void;
};

export type IntentDebugSnapshot = {
  reading: IntentReading;
  context: FunnelContext;
  contextReason: string;
  policy: string;
  events: number;
  depth: number;
};

function readLedger(key: string): InterventionLedger {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return emptyLedger();
    const parsed = JSON.parse(raw) as Partial<InterventionLedger>;
    return {
      shown: Array.isArray(parsed.shown) ? parsed.shown.slice(-10) : [],
      dismissals: Number(parsed.dismissals) || 0,
      converted: Boolean(parsed.converted),
      optedOut: Boolean(parsed.optedOut),
    };
  } catch {
    return emptyLedger();
  }
}

function writeLedger(key: string, ledger: InterventionLedger): void {
  try {
    sessionStorage.setItem(key, JSON.stringify(ledger));
  } catch {
    /* private mode — caps still hold for this page view */
  }
}

function insideCard(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest(`[${INTENT_CARD_ATTR}]`));
}

function scrollDepth(): number {
  const doc = document.documentElement;
  const max = Math.max(1, doc.scrollHeight - window.innerHeight);
  return Math.min(1, Math.max(0, window.scrollY / max));
}

export function useIntentTimeline(options: UseIntentTimelineOptions) {
  const config = resolveIntentConfig(options.config);
  const [active, setActive] = useState<Intervention | null>(null);
  const [debug, setDebug] = useState<IntentDebugSnapshot | null>(null);

  // Everything per-event lives in refs so scrolling never re-renders React.
  const timeline = useRef<TimelineEvent[]>([]);
  const startedAt = useRef(0);
  const ledgerKey = `${LEDGER_PREFIX}${options.scope}`;
  const ledger = useRef<InterventionLedger>(emptyLedger());
  const activeRef = useRef<Intervention | null>(null);
  const shownAt = useRef(0);
  const shownReasons = useRef<string[]>([]);
  const latest = useRef(options);
  latest.current = options;
  const configRef = useRef(config);
  configRef.current = config;

  const emit = useCallback((signal: IntentSignal) => {
    latest.current.onSignal?.(signal);
    try {
      window.dispatchEvent(new CustomEvent("axiom:intent", { detail: signal }));
    } catch {
      /* old browsers */
    }
  }, []);

  const hide = useCallback(
    (type: IntentSignal["type"], action?: string) => {
      const current = activeRef.current;
      if (!current) return;
      activeRef.current = null;
      setActive(null);
      if (type === "dismissed") ledger.current.dismissals += 1;
      writeLedger(ledgerKey, ledger.current);
      emit({ type, state: current.state, context: current.context, reasons: shownReasons.current, action });
    },
    [emit, ledgerKey],
  );

  const dismiss = useCallback(() => hide("dismissed"), [hide]);

  /** Record that the visitor acted on the card. `stop` ends interventions for the session. */
  const act = useCallback(
    (action: string, outcome: { converted?: boolean; optedOut?: boolean } = {}) => {
      if (outcome.converted) ledger.current.converted = true;
      if (outcome.optedOut) ledger.current.optedOut = true;
      hide("action", action);
    },
    [hide],
  );

  useEffect(() => {
    if (!config.enabled || typeof window === "undefined") return;
    startedAt.current = Date.now();
    ledger.current = readLedger(ledgerKey);
    const events = timeline.current;
    const add = (event: TimelineEvent) => pushEvent(events, event);

    let scrollState = { lastY: window.scrollY, extremeY: window.scrollY, direction: null as "up" | "down" | null };
    let lastScrollSample = { y: window.scrollY, t: Date.now() };
    let maxDepth = scrollDepth();
    let rafPending = false;
    let lastActivity = 0;
    let activeField: { field: string; since: number } | null = null;

    const markActivity = (now: number) => {
      if (now - lastActivity < ACTIVITY_THROTTLE_MS) return;
      lastActivity = now;
      add({ t: now, type: "activity" });
    };

    const onScroll = () => {
      if (rafPending) return;
      rafPending = true;
      window.requestAnimationFrame(() => {
        rafPending = false;
        const now = Date.now();
        const y = window.scrollY;
        const dt = Math.max(16, now - lastScrollSample.t);
        const velocity = ((y - lastScrollSample.y) / dt) * 1000;
        lastScrollSample = { y, t: now };
        const depth = scrollDepth();
        maxDepth = Math.max(maxDepth, depth);
        add({ t: now, type: "scroll", depth, velocity: Math.round(velocity) });
        const { next, reversed } = detectReversal(scrollState, y);
        scrollState = next;
        if (reversed) add({ t: now, type: "scroll_reversal", depth, direction: reversed });
        // Mobile "exit": a hard flick back to the top after reading.
        if (velocity <= FLICK_VELOCITY && depth < 0.08 && maxDepth > 0.3) {
          add({ t: now, type: "exit_intent", source: "flick_top" });
        }
      });
    };

    const onPointerDown = (event: PointerEvent) => {
      if (insideCard(event.target)) return;
      const now = Date.now();
      const el = event.target instanceof Element ? event.target.closest("a,button,[role=button],[data-axiom-cta]") : null;
      if (el) {
        const kind = classifyTap({
          href: el.getAttribute("href"),
          text: (el.textContent || el.getAttribute("aria-label") || "").slice(0, 80),
          dataCta: el.getAttribute("data-axiom-cta"),
        });
        add({ t: now, type: "tap", kind, label: (el.textContent || "").trim().slice(0, 40) });
        // They acted on their own; get the card out of the way. (classifyIntent already
        // stops high_intent_close after a booking tap; an abandoned drawer can still earn
        // the exit "call me back" card.)
        if ((kind === "book" || kind === "emergency" || kind === "call") && activeRef.current) {
          hide("action", `page_${kind}`);
        }
      }
      markActivity(now);
    };

    const fieldName = (el: Element) =>
      (el.getAttribute("name") || el.getAttribute("id") || el.getAttribute("type") || el.tagName).toLowerCase().slice(0, 40);
    const isField = (t: EventTarget | null): t is HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement =>
      t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement;

    const onFocusIn = (event: FocusEvent) => {
      if (!isField(event.target) || insideCard(event.target)) return;
      const now = Date.now();
      activeField = { field: fieldName(event.target), since: now };
      add({ t: now, type: "form_focus", field: activeField.field });
    };
    const onFocusOut = (event: FocusEvent) => {
      if (!isField(event.target) || insideCard(event.target)) return;
      const now = Date.now();
      const field = fieldName(event.target);
      const since = activeField?.field === field ? activeField.since : now;
      activeField = null;
      const value = "value" in event.target ? String(event.target.value || "") : "";
      add({ t: now, type: "form_blur", field, filled: value.trim().length > 0, ms: now - since });
    };
    const onInput = () => {
      // Typing resets the hesitation clock for the focused field.
      const now = Date.now();
      if (activeField) activeField = { ...activeField, since: now };
      markActivity(now);
    };

    const onVisibility = () => {
      add({ t: Date.now(), type: "visibility", hidden: document.visibilityState === "hidden" });
    };
    const onMouseOut = (event: MouseEvent) => {
      if (event.relatedTarget || event.clientY > 0) return;
      add({ t: Date.now(), type: "exit_intent", source: "pointer_top" });
    };
    const onPageHide = () => add({ t: Date.now(), type: "exit_intent", source: "pagehide" });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && activeRef.current) hide("dismissed");
      markActivity(Date.now());
    };
    const onMove = () => markActivity(Date.now());

    // Section dwell via IntersectionObserver.
    const ratios = new Map<Element, number>();
    const names = new Map<Element, string>();
    let currentSection: string | null = null;
    let sectionSince = Date.now();
    const observer =
      "IntersectionObserver" in window
        ? new IntersectionObserver(
            (entries) => {
              for (const entry of entries) ratios.set(entry.target, entry.isIntersecting ? entry.intersectionRatio : 0);
            },
            { threshold: [0, 0.25, 0.5, 0.75, 1] },
          )
        : null;
    const sectionEls = Array.from(document.querySelectorAll("[data-axiom-section], main section, footer")).filter(
      (el) => !el.closest(`[${INTENT_CARD_ATTR}]`),
    );
    for (const el of sectionEls) {
      names.set(
        el,
        sectionName({
          data: el.getAttribute("data-axiom-section"),
          id: el.id,
          heading: el.querySelector("h1,h2")?.textContent,
          tag: el.tagName,
        }),
      );
      observer?.observe(el);
    }

    const flushSection = (now: number, force: boolean) => {
      if (document.visibilityState === "hidden") {
        sectionSince = now;
        return;
      }
      let best: Element | null = null;
      let bestRatio = 0.3;
      for (const [el, ratio] of ratios) {
        if (ratio > bestRatio) {
          best = el;
          bestRatio = ratio;
        }
      }
      const next = best ? names.get(best) ?? null : null;
      const elapsed = now - sectionSince;
      if (currentSection && (next !== currentSection || (force && elapsed >= SECTION_FLUSH_MS))) {
        if (elapsed >= 500) add({ t: now, type: "section_dwell", section: currentSection, ms: elapsed });
        sectionSince = now;
      }
      if (next !== currentSection) {
        currentSection = next;
        sectionSince = now;
      }
    };

    const tick = () => {
      if (document.hidden) return;
      const now = Date.now();
      flushSection(now, true);
      const cfg = configRef.current;
      const opts = latest.current;

      // Auto-hide an untouched card (not a dismissal).
      if (activeRef.current && now - shownAt.current >= cfg.autoHideMs) hide("auto_hidden");

      const features = deriveFeatures(events, now, startedAt.current, cfg.thresholds, activeField);
      const reading = classifyIntent(features, cfg.thresholds);
      const resolved = resolveFunnelContext({
        explicit: opts.context,
        urgent: opts.urgent,
        niche: opts.shop.niche,
        month: new Date(now).getMonth(),
        features,
      });
      const decision = activeRef.current
        ? ({ allow: false, why: "card already showing" } as const)
        : decideIntervention(
            reading.state,
            ledger.current,
            {
              now,
              sessionMs: features.sessionMs,
              blocked: Boolean(opts.blocked),
              visible: document.visibilityState !== "hidden",
            },
            cfg,
          );

      if (decision.allow && reading.state) {
        const intervention = buildIntervention(reading.state, resolved.context, opts.shop);
        ledger.current.shown.push({ state: reading.state, t: now });
        writeLedger(ledgerKey, ledger.current);
        activeRef.current = intervention;
        shownAt.current = now;
        shownReasons.current = reading.reasons;
        setActive(intervention);
        emit({ type: "shown", state: intervention.state, context: intervention.context, reasons: reading.reasons });
      }

      if (opts.debug) {
        setDebug({
          reading,
          context: resolved.context,
          contextReason: resolved.reason,
          policy: decision.allow ? "allowed" : decision.why,
          events: events.length,
          depth: Math.round(features.depth * 100),
        });
      }
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("pointerdown", onPointerDown, { capture: true, passive: true });
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);
    document.addEventListener("input", onInput, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);
    document.addEventListener("mouseout", onMouseOut);
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pagehide", onPageHide);
    const timer = window.setInterval(tick, TICK_MS);

    return () => {
      window.clearInterval(timer);
      observer?.disconnect();
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("pointerdown", onPointerDown, { capture: true });
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
      document.removeEventListener("input", onInput);
      document.removeEventListener("visibilitychange", onVisibility);
      document.removeEventListener("mouseout", onMouseOut);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointermove", onMove);
      window.removeEventListener("pagehide", onPageHide);
    };
    // Listeners read live options through refs; re-arm only when the scope or on/off changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config.enabled, ledgerKey]);

  return { active, dismiss, act, debug };
}
