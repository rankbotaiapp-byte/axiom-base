/**
 * Behavioral timeline + intent states for Axiom storefronts.
 *
 * Pure module (no DOM, no I/O) so every rule is unit-testable. The browser
 * hook in `src/components/storefront/useIntentTimeline.ts` feeds events in;
 * `IntentAssist.tsx` renders whatever `decideIntervention` allows.
 *
 * Design rules:
 *  - States are derived from simple, named thresholds; every decision carries
 *    human-readable `reasons` so it can be audited in `?intent_debug=1`.
 *  - Interventions are rate-limited: warm-up, global gap, per-state cooldown,
 *    per-state cap, session cap, and a hard stop after repeated dismissals.
 *  - Nothing here blocks the page; the UI layer is a non-modal card.
 */

export const INTENT_STATES = ["high_intent_close", "confused_or_stalled", "likely_exit"] as const;
export type IntentState = (typeof INTENT_STATES)[number];

export const FUNNEL_CONTEXTS = ["emergency", "seasonal", "proof", "counter"] as const;
export type FunnelContext = (typeof FUNNEL_CONTEXTS)[number];

export type TapKind = "book" | "emergency" | "call" | "cta" | "other";

export type TimelineEvent =
  | { t: number; type: "scroll"; depth: number; velocity: number }
  | { t: number; type: "scroll_reversal"; depth: number; direction: "up" | "down" }
  | { t: number; type: "tap"; kind: TapKind; label: string }
  | { t: number; type: "section_dwell"; section: string; ms: number }
  | { t: number; type: "form_focus"; field: string }
  | { t: number; type: "form_blur"; field: string; filled: boolean; ms: number }
  | { t: number; type: "visibility"; hidden: boolean }
  | { t: number; type: "exit_intent"; source: "pointer_top" | "flick_top" | "pagehide" }
  | { t: number; type: "activity" };

export type IntentThresholds = {
  /** Seconds of dwell on the booking/services section that counts as buying intent. */
  bookingDwellMs: number;
  /** Seconds of dwell on proof/reviews that counts as warming up. */
  proofDwellMs: number;
  /** Depth (0–1) considered "read most of the page". */
  deepScroll: number;
  /** Score needed for high_intent_close. */
  highIntentScore: number;
  /** Direction changes inside `reversalWindowMs` that look like hunting. */
  reversalCount: number;
  reversalWindowMs: number;
  /** A focused field left empty this long is hesitation. */
  formHesitationMs: number;
  /** Idle mid-page this long reads as stalled… */
  stalledIdleMs: number;
  /** …and this long after engaging reads as about to leave. */
  exitIdleMs: number;
  /** Exit signals older than this are ignored. */
  exitSignalFreshMs: number;
  /** Minimum depth before a visitor counts as engaged. */
  engagedDepth: number;
};

export type IntentConfig = {
  enabled: boolean;
  /** No interventions during the first N ms of a visit. */
  warmupMs: number;
  /** Minimum gap between any two interventions. */
  minGapMs: number;
  /** Total interventions per browser session. */
  maxPerSession: number;
  /** Per-state cooldown after it was shown. */
  cooldownMs: Record<IntentState, number>;
  /** Per-state cap per session. */
  maxPerState: Record<IntentState, number>;
  /** Dismissals after which nothing else shows this session. */
  maxDismissals: number;
  /** Card hides itself (not counted as a dismissal) after this long untouched. */
  autoHideMs: number;
  thresholds: IntentThresholds;
};

export const DEFAULT_INTENT_CONFIG: IntentConfig = {
  enabled: true,
  warmupMs: 6_000,
  minGapMs: 30_000,
  maxPerSession: 2,
  cooldownMs: {
    high_intent_close: 120_000,
    confused_or_stalled: 90_000,
    likely_exit: 180_000,
  },
  maxPerState: {
    high_intent_close: 1,
    confused_or_stalled: 1,
    likely_exit: 1,
  },
  maxDismissals: 2,
  autoHideMs: 15_000,
  thresholds: {
    bookingDwellMs: 8_000,
    proofDwellMs: 10_000,
    deepScroll: 0.6,
    highIntentScore: 3,
    reversalCount: 3,
    reversalWindowMs: 20_000,
    formHesitationMs: 8_000,
    stalledIdleMs: 18_000,
    exitIdleMs: 45_000,
    exitSignalFreshMs: 3_000,
    engagedDepth: 0.15,
  },
};

export type IntentConfigInput = Partial<Omit<IntentConfig, "cooldownMs" | "maxPerState" | "thresholds">> & {
  cooldownMs?: Partial<Record<IntentState, number>>;
  maxPerState?: Partial<Record<IntentState, number>>;
  thresholds?: Partial<IntentThresholds>;
};

/** Merge a partial override onto the defaults (shallow per group). */
export function resolveIntentConfig(input: IntentConfigInput = {}): IntentConfig {
  return {
    ...DEFAULT_INTENT_CONFIG,
    ...input,
    cooldownMs: { ...DEFAULT_INTENT_CONFIG.cooldownMs, ...input.cooldownMs },
    maxPerState: { ...DEFAULT_INTENT_CONFIG.maxPerState, ...input.maxPerState },
    thresholds: { ...DEFAULT_INTENT_CONFIG.thresholds, ...input.thresholds },
  };
}

/* ------------------------------------------------------------------ */
/* Timeline                                                            */
/* ------------------------------------------------------------------ */

export const TIMELINE_LIMIT = 240;

/** Append with a hard cap so a long visit never grows memory unbounded. */
export function pushEvent(timeline: TimelineEvent[], event: TimelineEvent, limit = TIMELINE_LIMIT): TimelineEvent[] {
  timeline.push(event);
  if (timeline.length > limit) timeline.splice(0, timeline.length - limit);
  return timeline;
}

const BOOKING_SECTIONS = /^(book|booking|services?|pricing|price|quote|schedule)$/i;
const PROOF_SECTIONS = /^(proof|reviews?|testimonials?|projects?|gallery|work)$/i;

export type TimelineFeatures = {
  sessionMs: number;
  idleMs: number;
  maxDepth: number;
  depth: number;
  recentReversals: number;
  bookingDwellMs: number;
  proofDwellMs: number;
  ctaTaps: number;
  bookingTaps: number;
  lastExitSignalAgoMs: number | null;
  exitSource: string | null;
  hesitantFields: number;
  activeFieldMs: number;
  hiddenCount: number;
  dwellBySection: Record<string, number>;
};

export function deriveFeatures(
  timeline: readonly TimelineEvent[],
  now: number,
  startedAt: number,
  thresholds: IntentThresholds = DEFAULT_INTENT_CONFIG.thresholds,
  activeField: { field: string; since: number } | null = null,
): TimelineFeatures {
  let lastActivity = startedAt;
  let maxDepth = 0;
  let depth = 0;
  let recentReversals = 0;
  let ctaTaps = 0;
  let bookingTaps = 0;
  let lastExit: TimelineEvent | null = null;
  let hesitantFields = 0;
  let hiddenCount = 0;
  const dwellBySection: Record<string, number> = {};

  for (const event of timeline) {
    if (event.type !== "visibility" && event.type !== "exit_intent") lastActivity = Math.max(lastActivity, event.t);
    switch (event.type) {
      case "scroll":
        depth = event.depth;
        if (event.depth > maxDepth) maxDepth = event.depth;
        break;
      case "scroll_reversal":
        if (now - event.t <= thresholds.reversalWindowMs) recentReversals += 1;
        break;
      case "tap":
        if (event.kind !== "other") ctaTaps += 1;
        if (event.kind === "book" || event.kind === "emergency" || event.kind === "call") bookingTaps += 1;
        break;
      case "section_dwell":
        dwellBySection[event.section] = (dwellBySection[event.section] ?? 0) + event.ms;
        break;
      case "form_blur":
        if (!event.filled && event.ms >= thresholds.formHesitationMs / 2) hesitantFields += 1;
        break;
      case "visibility":
        if (event.hidden) hiddenCount += 1;
        else lastActivity = Math.max(lastActivity, event.t);
        break;
      case "exit_intent":
        lastExit = event;
        break;
      default:
        break;
    }
  }

  let bookingDwellMs = 0;
  let proofDwellMs = 0;
  for (const [section, ms] of Object.entries(dwellBySection)) {
    if (BOOKING_SECTIONS.test(section)) bookingDwellMs += ms;
    if (PROOF_SECTIONS.test(section)) proofDwellMs += ms;
  }

  const activeFieldMs = activeField ? Math.max(0, now - activeField.since) : 0;
  if (activeFieldMs >= thresholds.formHesitationMs) hesitantFields += 1;

  return {
    sessionMs: Math.max(0, now - startedAt),
    idleMs: Math.max(0, now - lastActivity),
    maxDepth,
    depth,
    recentReversals,
    bookingDwellMs,
    proofDwellMs,
    ctaTaps,
    bookingTaps,
    lastExitSignalAgoMs: lastExit ? Math.max(0, now - lastExit.t) : null,
    exitSource: lastExit && lastExit.type === "exit_intent" ? lastExit.source : null,
    hesitantFields,
    activeFieldMs,
    hiddenCount,
    dwellBySection,
  };
}

/* ------------------------------------------------------------------ */
/* Intent states                                                       */
/* ------------------------------------------------------------------ */

export type IntentReading = {
  state: IntentState | null;
  reasons: string[];
  /** Every state that qualified, highest priority first. */
  candidates: IntentState[];
};

/**
 * Transparent rules. Priority when several qualify:
 * likely_exit (last chance) > high_intent_close > confused_or_stalled.
 */
export function classifyIntent(
  f: TimelineFeatures,
  thresholds: IntentThresholds = DEFAULT_INTENT_CONFIG.thresholds,
): IntentReading {
  const reasons: Record<IntentState, string[]> = {
    likely_exit: [],
    high_intent_close: [],
    confused_or_stalled: [],
  };
  const engaged = f.maxDepth >= thresholds.engagedDepth || f.sessionMs >= 15_000;

  // likely_exit
  if (engaged && f.lastExitSignalAgoMs !== null && f.lastExitSignalAgoMs <= thresholds.exitSignalFreshMs) {
    reasons.likely_exit.push(`exit signal (${f.exitSource})`);
  }
  if (engaged && f.idleMs >= thresholds.exitIdleMs) {
    reasons.likely_exit.push(`idle ${Math.round(f.idleMs / 1000)}s after engaging`);
  }

  // high_intent_close — additive score, each rule named
  let score = 0;
  if (f.bookingDwellMs >= thresholds.bookingDwellMs) {
    score += 2;
    reasons.high_intent_close.push(`booking/services dwell ${Math.round(f.bookingDwellMs / 1000)}s`);
  }
  if (f.maxDepth >= thresholds.deepScroll) {
    score += 1;
    reasons.high_intent_close.push(`read ${Math.round(f.maxDepth * 100)}% of page`);
  }
  if (f.proofDwellMs >= thresholds.proofDwellMs) {
    score += 1;
    reasons.high_intent_close.push(`proof dwell ${Math.round(f.proofDwellMs / 1000)}s`);
  }
  if (f.ctaTaps > 0 && f.bookingTaps === 0) {
    score += 1;
    reasons.high_intent_close.push("tapped a CTA without booking");
  }
  if (f.hiddenCount > 0 && f.idleMs < 5_000) {
    score += 1;
    reasons.high_intent_close.push("came back to the tab");
  }
  // Already started booking/calling → don't nag them to close.
  if (f.bookingTaps > 0 || score < thresholds.highIntentScore) reasons.high_intent_close = [];

  // confused_or_stalled
  if (f.recentReversals >= thresholds.reversalCount) {
    reasons.confused_or_stalled.push(`${f.recentReversals} scroll reversals in ${thresholds.reversalWindowMs / 1000}s`);
  }
  if (f.hesitantFields > 0) {
    reasons.confused_or_stalled.push("hesitated on a form field");
  }
  if (
    f.idleMs >= thresholds.stalledIdleMs &&
    f.idleMs < thresholds.exitIdleMs &&
    f.depth >= 0.2 &&
    f.depth <= 0.9 &&
    f.bookingTaps === 0
  ) {
    reasons.confused_or_stalled.push(`paused ${Math.round(f.idleMs / 1000)}s mid-page`);
  }

  const order: IntentState[] = ["likely_exit", "high_intent_close", "confused_or_stalled"];
  const candidates = order.filter((state) => reasons[state].length > 0);
  const state = candidates[0] ?? null;
  return { state, reasons: state ? reasons[state] : [], candidates };
}

/* ------------------------------------------------------------------ */
/* Policy: cooldowns + caps                                            */
/* ------------------------------------------------------------------ */

export type InterventionLedger = {
  shown: Array<{ state: IntentState; t: number }>;
  dismissals: number;
  /** Visitor converted (booked / called) — stop selling. */
  converted: boolean;
  /** Visitor said "just looking" — stop selling. */
  optedOut: boolean;
};

export function emptyLedger(): InterventionLedger {
  return { shown: [], dismissals: 0, converted: false, optedOut: false };
}

export type PolicyDecision = { allow: true } | { allow: false; why: string };

export function decideIntervention(
  state: IntentState | null,
  ledger: InterventionLedger,
  ctx: { now: number; sessionMs: number; blocked: boolean; visible: boolean },
  config: IntentConfig = DEFAULT_INTENT_CONFIG,
): PolicyDecision {
  if (!config.enabled) return { allow: false, why: "disabled" };
  if (!state) return { allow: false, why: "no state" };
  if (!ctx.visible) return { allow: false, why: "tab hidden" };
  if (ctx.blocked) return { allow: false, why: "another panel is open" };
  if (ledger.converted) return { allow: false, why: "already converted" };
  if (ledger.optedOut) return { allow: false, why: "visitor opted out" };
  if (ledger.dismissals >= config.maxDismissals) return { allow: false, why: "dismissal limit" };
  if (ctx.sessionMs < config.warmupMs) return { allow: false, why: "warm-up" };
  if (ledger.shown.length >= config.maxPerSession) return { allow: false, why: "session cap" };
  const last = ledger.shown[ledger.shown.length - 1];
  const gap = config.minGapMs * (ledger.dismissals > 0 ? 2 : 1);
  if (last && ctx.now - last.t < gap) return { allow: false, why: "global gap" };
  const sameState = ledger.shown.filter((entry) => entry.state === state);
  if (sameState.length >= config.maxPerState[state]) return { allow: false, why: `${state} cap` };
  const lastSame = sameState[sameState.length - 1];
  if (lastSame && ctx.now - lastSame.t < config.cooldownMs[state]) return { allow: false, why: `${state} cooldown` };
  return { allow: true };
}

/* ------------------------------------------------------------------ */
/* Funnel context                                                      */
/* ------------------------------------------------------------------ */

export type FunnelContextInput = {
  explicit?: string | null;
  urgent?: boolean;
  niche?: string;
  month?: number;
  features?: Pick<TimelineFeatures, "proofDwellMs" | "bookingDwellMs" | "recentReversals" | "hesitantFields"> | null;
};

export function isFunnelContext(value: unknown): value is FunnelContext {
  return typeof value === "string" && (FUNNEL_CONTEXTS as readonly string[]).includes(value);
}

/** Peak months (0 = Jan) when "seasonal" framing beats generic proof. */
const SEASONAL_PEAKS: Array<[RegExp, number[]]> = [
  [/hvac|heat|furnace|air|cool/i, [0, 1, 5, 6, 7, 11]],
  [/plumb|drain|water/i, [0, 1, 11]],
  [/roof|gutter/i, [2, 3, 8, 9, 10]],
  [/lawn|landscap|yard|tree|clearing|pest/i, [2, 3, 4, 5]],
  [/snow|plow/i, [0, 1, 11]],
];

export function isSeasonalPeak(niche = "", month = new Date().getMonth()): boolean {
  return SEASONAL_PEAKS.some(([pattern, months]) => pattern.test(niche) && months.includes(month));
}

/**
 * Explicit (?ctx= or config) wins, then urgency, then live behavior
 * (price hunting → counter, long proof reading → proof), then season, else proof.
 */
export function resolveFunnelContext(input: FunnelContextInput): { context: FunnelContext; reason: string } {
  if (isFunnelContext(input.explicit)) return { context: input.explicit, reason: "explicit" };
  if (input.urgent) return { context: "emergency", reason: "urgent visit" };
  const f = input.features;
  if (f && (f.hesitantFields > 0 || (f.recentReversals >= 2 && f.bookingDwellMs > 0))) {
    return { context: "counter", reason: "hesitating around price/booking" };
  }
  if (f && f.proofDwellMs >= 6_000 && f.proofDwellMs > f.bookingDwellMs) {
    return { context: "proof", reason: "reading proof" };
  }
  if (isSeasonalPeak(input.niche, input.month)) return { context: "seasonal", reason: "seasonal peak" };
  return { context: "proof", reason: "default" };
}

/* ------------------------------------------------------------------ */
/* Intervention copy                                                   */
/* ------------------------------------------------------------------ */

export type InterventionActionKind = "book" | "emergency" | "call" | "callback" | "save" | "answer";

export type InterventionAction = {
  id: string;
  label: string;
  kind: InterventionActionKind;
  primary?: boolean;
};

export type Intervention = {
  state: IntentState;
  context: FunnelContext;
  title: string;
  body: string;
  /** One-question helper (confused_or_stalled only). */
  question?: string;
  actions: InterventionAction[];
};

export type HelperAnswer = "price" | "timing" | "fit" | "browsing";

export const HELPER_ANSWERS: Array<{ id: HelperAnswer; label: string }> = [
  { id: "price", label: "What it costs" },
  { id: "timing", label: "How soon you can come" },
  { id: "fit", label: "Is this the right fix?" },
  { id: "browsing", label: "Just looking" },
];

/** What each helper answer does — kept here so it's testable and obvious. */
export function helperAnswerAction(answer: HelperAnswer, context: FunnelContext): InterventionActionKind | "help" | "stop" {
  if (answer === "browsing") return "stop";
  if (answer === "timing") return context === "emergency" ? "emergency" : "book";
  if (answer === "fit") return "help";
  return "book";
}

export function buildIntervention(
  state: IntentState,
  context: FunnelContext,
  shop: { name: string; phone?: string },
): Intervention {
  const name = shop.name.trim() || "We";
  const hasPhone = Boolean(shop.phone && shop.phone.replace(/\D/g, "").length >= 10);
  const call: InterventionAction[] = hasPhone ? [{ id: "call", label: `Call ${shop.phone}`, kind: "call" }] : [];

  if (state === "high_intent_close") {
    const copy: Record<FunnelContext, { title: string; body: string; action: InterventionAction }> = {
      emergency: {
        title: "Need someone out today?",
        body: `${name} can send a tech — one tap starts it.`,
        action: { id: "emergency", label: "Send a tech", kind: "emergency", primary: true },
      },
      seasonal: {
        title: "Grab a slot before the rush",
        body: "Seasonal calendars fill fast. Pick a window in under a minute.",
        action: { id: "book", label: "Pick a window", kind: "book", primary: true },
      },
      proof: {
        title: "Want results like these?",
        body: `Book ${name} in one tap — no account needed.`,
        action: { id: "book", label: "Book a visit", kind: "book", primary: true },
      },
      counter: {
        title: "Get the price first",
        body: `Tell ${name} the job and they confirm the price before any work starts.`,
        action: { id: "book", label: "Get my price", kind: "book", primary: true },
      },
    };
    const c = copy[context];
    return { state, context, title: c.title, body: c.body, actions: [c.action, ...call] };
  }

  if (state === "confused_or_stalled") {
    const question: Record<FunnelContext, string> = {
      emergency: "What do you need to know first?",
      seasonal: "What would help you decide?",
      proof: "What would help you decide?",
      counter: "What's holding you back?",
    };
    return {
      state,
      context,
      title: "Quick question",
      body: "One tap — we'll take you straight to it.",
      question: question[context],
      actions: HELPER_ANSWERS.map((answer) => ({ id: answer.id, label: answer.label, kind: "answer" as const })),
    };
  }

  const exit: Record<FunnelContext, { title: string; body: string; actions: InterventionAction[] }> = {
    emergency: {
      title: "Before you go",
      body: `Save ${name}'s number or get a call back in minutes.`,
      actions: hasPhone
        ? [{ ...call[0], primary: true }, { id: "callback", label: "Call me back", kind: "callback" }]
        : [{ id: "callback", label: "Call me back", kind: "callback", primary: true }],
    },
    seasonal: {
      title: "Not ready to book?",
      body: "Get a call back when it suits you, or save this page.",
      actions: [
        { id: "callback", label: "Call me back", kind: "callback", primary: true },
        { id: "save", label: "Save link", kind: "save" },
      ],
    },
    proof: {
      title: "Save this for later?",
      body: `Keep ${name}'s page handy, or ask for a quick call back.`,
      actions: [
        { id: "save", label: "Save link", kind: "save", primary: true },
        { id: "callback", label: "Call me back", kind: "callback" },
      ],
    },
    counter: {
      title: "Want a price without the pressure?",
      body: `${name} can call back with a firm number — no obligation.`,
      actions: [
        { id: "callback", label: "Call me with a price", kind: "callback", primary: true },
        { id: "save", label: "Save link", kind: "save" },
      ],
    },
  };
  const e = exit[context];
  return { state, context, title: e.title, body: e.body, actions: e.actions };
}

/* ------------------------------------------------------------------ */
/* DOM-free classification helpers (used by the hook, tested here)     */
/* ------------------------------------------------------------------ */

/** Classify a tapped element from its href / text / data attribute. */
export function classifyTap(input: { href?: string | null; text?: string | null; dataCta?: string | null }): TapKind {
  const data = (input.dataCta || "").toLowerCase();
  if (data === "book" || data === "emergency" || data === "call" || data === "cta") return data;
  const href = (input.href || "").toLowerCase();
  if (href.startsWith("tel:")) return "call";
  const text = (input.text || "").toLowerCase();
  if (/\b(emergency|urgent|asap|send a tech|dispatch)\b|24\/7/.test(text)) return "emergency";
  if (/\b(book|schedule|appointment|reserve|get (?:a |my )?(?:quote|price|estimate)|request)\b/.test(text)) return "book";
  if (/\b(call)\b/.test(text)) return "call";
  if (/\b(claim|start|unlock|get started|contact|text us)\b/.test(text) || href.includes("#book")) return "cta";
  return "other";
}

/** Normalize a section label from data attribute / id / heading text. */
export function sectionName(input: { data?: string | null; id?: string | null; heading?: string | null; tag?: string }): string {
  const raw = input.data || input.id || input.heading || input.tag || "section";
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "section";
}

/** Track scroll direction changes with a minimum travel to ignore jitter. */
export function detectReversal(
  prev: { lastY: number; extremeY: number; direction: "up" | "down" | null },
  y: number,
  minTravel = 80,
): { next: { lastY: number; extremeY: number; direction: "up" | "down" | null }; reversed: "up" | "down" | null } {
  const delta = y - prev.lastY;
  if (delta === 0) return { next: prev, reversed: null };
  const direction: "up" | "down" = delta > 0 ? "down" : "up";
  if (prev.direction === null) return { next: { lastY: y, extremeY: y, direction }, reversed: null };
  if (direction === prev.direction) {
    return { next: { lastY: y, extremeY: y, direction }, reversed: null };
  }
  // Direction flipped: only counts once the visitor travels far enough back.
  if (Math.abs(y - prev.extremeY) < minTravel) return { next: { ...prev, lastY: y }, reversed: null };
  return { next: { lastY: y, extremeY: y, direction }, reversed: direction };
}
