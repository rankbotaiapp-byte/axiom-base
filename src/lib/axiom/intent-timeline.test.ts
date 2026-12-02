import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_INTENT_CONFIG,
  FUNNEL_CONTEXTS,
  INTENT_STATES,
  TIMELINE_LIMIT,
  buildIntervention,
  classifyIntent,
  classifyTap,
  decideIntervention,
  deriveFeatures,
  detectReversal,
  emptyLedger,
  helperAnswerAction,
  pushEvent,
  resolveFunnelContext,
  resolveIntentConfig,
  type TimelineEvent,
} from "./intent-timeline.ts";

const T0 = 1_000_000;
const th = DEFAULT_INTENT_CONFIG.thresholds;

function read(events: TimelineEvent[], nowOffset: number, activeField: { field: string; since: number } | null = null) {
  const features = deriveFeatures(events, T0 + nowOffset, T0, th, activeField);
  return { features, reading: classifyIntent(features, th) };
}

const scroll = (t: number, depth: number): TimelineEvent => ({ t: T0 + t, type: "scroll", depth, velocity: 300 });
const dwell = (t: number, section: string, ms: number): TimelineEvent => ({ t: T0 + t, type: "section_dwell", section, ms });

test("a fresh visit has no intent state", () => {
  const { reading } = read([scroll(500, 0.05)], 3_000);
  assert.equal(reading.state, null);
});

test("booking dwell + deep scroll reads as high_intent_close with named reasons", () => {
  const { reading } = read([scroll(2_000, 0.7), dwell(12_000, "services", 9_000)], 13_000);
  assert.equal(reading.state, "high_intent_close");
  assert.ok(reading.reasons.some((r) => r.includes("booking/services dwell")));
  assert.ok(reading.reasons.some((r) => r.includes("read 70%")));
});

test("high_intent_close is suppressed once the visitor taps book/call themselves", () => {
  const { reading } = read(
    [scroll(2_000, 0.7), dwell(12_000, "services", 9_000), { t: T0 + 12_500, type: "tap", kind: "book", label: "Book" }],
    13_000,
  );
  assert.notEqual(reading.state, "high_intent_close");
});

test("scroll hunting (3 reversals in 20s) reads as confused_or_stalled", () => {
  const rev = (t: number): TimelineEvent => ({ t: T0 + t, type: "scroll_reversal", depth: 0.4, direction: "up" });
  const { reading } = read([scroll(1_000, 0.4), rev(5_000), rev(8_000), rev(11_000)], 12_000);
  assert.equal(reading.state, "confused_or_stalled");
});

test("old reversals fall out of the window", () => {
  const rev = (t: number): TimelineEvent => ({ t: T0 + t, type: "scroll_reversal", depth: 0.4, direction: "up" });
  const { reading } = read([scroll(1_000, 0.4), rev(2_000), rev(3_000), rev(4_000), { t: T0 + 40_000, type: "activity" }], 41_000);
  assert.equal(reading.state, null);
});

test("form hesitation (focused, empty, 8s+) reads as confused_or_stalled", () => {
  const { reading } = read([scroll(1_000, 0.5), { t: T0 + 2_000, type: "form_focus", field: "phone" }], 11_000, {
    field: "phone",
    since: T0 + 2_000,
  });
  assert.equal(reading.state, "confused_or_stalled");
  assert.ok(reading.reasons.includes("hesitated on a form field"));
});

test("mid-page pause of 18s+ reads as stalled; 45s+ after engaging reads as likely_exit", () => {
  const events = [scroll(1_000, 0.5)];
  assert.equal(read(events, 20_000).reading.state, "confused_or_stalled");
  assert.equal(read(events, 47_000).reading.state, "likely_exit");
});

test("fresh exit signal after engaging reads as likely_exit and beats other states", () => {
  const events: TimelineEvent[] = [
    scroll(2_000, 0.7),
    dwell(12_000, "services", 9_000),
    { t: T0 + 12_800, type: "exit_intent", source: "pointer_top" },
  ];
  const { reading } = read(events, 13_000);
  assert.equal(reading.state, "likely_exit");
  assert.deepEqual(reading.candidates.slice(0, 2), ["likely_exit", "high_intent_close"]);
  // Stale exit signal no longer counts.
  assert.notEqual(read(events, 20_000).reading.state, "likely_exit");
});

test("exit signal on an instant bounce (not engaged) is ignored", () => {
  const { reading } = read([{ t: T0 + 2_000, type: "exit_intent", source: "pointer_top" }], 2_500);
  assert.equal(reading.state, null);
});

/* ---------------- policy ---------------- */

const ctx = (now: number, extra: Partial<{ sessionMs: number; blocked: boolean; visible: boolean }> = {}) => ({
  now,
  sessionMs: extra.sessionMs ?? 60_000,
  blocked: extra.blocked ?? false,
  visible: extra.visible ?? true,
});

test("policy: warm-up, blocked UI, hidden tab, disabled", () => {
  const ledger = emptyLedger();
  assert.deepEqual(decideIntervention("high_intent_close", ledger, ctx(T0, { sessionMs: 2_000 })), { allow: false, why: "warm-up" });
  assert.equal(decideIntervention("high_intent_close", ledger, ctx(T0, { blocked: true })).allow, false);
  assert.equal(decideIntervention("high_intent_close", ledger, ctx(T0, { visible: false })).allow, false);
  assert.equal(
    decideIntervention("high_intent_close", ledger, ctx(T0), resolveIntentConfig({ enabled: false })).allow,
    false,
  );
  assert.equal(decideIntervention("high_intent_close", ledger, ctx(T0)).allow, true);
});

test("policy: global gap, per-state cap, session cap", () => {
  const ledger = emptyLedger();
  ledger.shown.push({ state: "confused_or_stalled", t: T0 });
  assert.deepEqual(decideIntervention("high_intent_close", ledger, ctx(T0 + 10_000)), { allow: false, why: "global gap" });
  assert.equal(decideIntervention("high_intent_close", ledger, ctx(T0 + 31_000)).allow, true);
  assert.deepEqual(decideIntervention("confused_or_stalled", ledger, ctx(T0 + 200_000)), {
    allow: false,
    why: "confused_or_stalled cap",
  });
  ledger.shown.push({ state: "high_intent_close", t: T0 + 31_000 });
  assert.deepEqual(decideIntervention("likely_exit", ledger, ctx(T0 + 500_000)), { allow: false, why: "session cap" });
});

test("policy: per-state cooldown applies when the cap allows repeats", () => {
  const config = resolveIntentConfig({ maxPerSession: 5, maxPerState: { likely_exit: 3 } });
  const ledger = emptyLedger();
  ledger.shown.push({ state: "likely_exit", t: T0 });
  assert.deepEqual(decideIntervention("likely_exit", ledger, ctx(T0 + 60_000), config), {
    allow: false,
    why: "likely_exit cooldown",
  });
  assert.equal(decideIntervention("likely_exit", ledger, ctx(T0 + 181_000), config).allow, true);
});

test("policy: a dismissal doubles the gap; two dismissals stop everything", () => {
  const ledger = emptyLedger();
  ledger.shown.push({ state: "confused_or_stalled", t: T0 });
  ledger.dismissals = 1;
  assert.equal(decideIntervention("high_intent_close", ledger, ctx(T0 + 40_000)).allow, false);
  assert.equal(decideIntervention("high_intent_close", ledger, ctx(T0 + 61_000)).allow, true);
  ledger.dismissals = 2;
  assert.deepEqual(decideIntervention("high_intent_close", ledger, ctx(T0 + 900_000)), { allow: false, why: "dismissal limit" });
});

test("policy: converted or opted-out visitors are never prompted again", () => {
  assert.equal(decideIntervention("likely_exit", { ...emptyLedger(), converted: true }, ctx(T0)).allow, false);
  assert.equal(decideIntervention("likely_exit", { ...emptyLedger(), optedOut: true }, ctx(T0)).allow, false);
});

/* ---------------- context ---------------- */

test("funnel context: explicit > urgent > behavior > season > proof", () => {
  assert.equal(resolveFunnelContext({ explicit: "counter", urgent: true }).context, "counter");
  assert.equal(resolveFunnelContext({ explicit: "bogus", urgent: true }).context, "emergency");
  const hunting = { proofDwellMs: 0, bookingDwellMs: 4_000, recentReversals: 2, hesitantFields: 0 };
  assert.equal(resolveFunnelContext({ features: hunting }).context, "counter");
  const reading = { proofDwellMs: 9_000, bookingDwellMs: 1_000, recentReversals: 0, hesitantFields: 0 };
  assert.equal(resolveFunnelContext({ features: reading }).context, "proof");
  assert.equal(resolveFunnelContext({ niche: "hvac-pros", month: 6 }).context, "seasonal");
  assert.equal(resolveFunnelContext({ niche: "hvac-pros", month: 3 }).context, "proof");
});

/* ---------------- copy ---------------- */

test("every state × context renders short copy with at least one action", () => {
  for (const state of INTENT_STATES) {
    for (const context of FUNNEL_CONTEXTS) {
      const card = buildIntervention(state, context, { name: "Rogue Plumbing", phone: "(541) 555-0148" });
      assert.ok(card.title.length > 0 && card.title.length <= 40, `${state}/${context} title`);
      assert.ok(card.body.length <= 90, `${state}/${context} body`);
      assert.ok(card.actions.length >= 1 && card.actions.length <= 4, `${state}/${context} actions`);
    }
  }
});

test("call actions disappear when the shop has no usable phone", () => {
  for (const state of INTENT_STATES) {
    for (const context of FUNNEL_CONTEXTS) {
      const card = buildIntervention(state, context, { name: "Rogue Plumbing", phone: "" });
      assert.ok(!card.actions.some((a) => a.kind === "call"), `${state}/${context}`);
      assert.ok(card.actions.length >= 1);
    }
  }
});

test("stalled helper is one question; 'just looking' stops prompting", () => {
  const card = buildIntervention("confused_or_stalled", "counter", { name: "Shop" });
  assert.ok(card.question);
  assert.equal(helperAnswerAction("browsing", "counter"), "stop");
  assert.equal(helperAnswerAction("timing", "emergency"), "emergency");
  assert.equal(helperAnswerAction("timing", "seasonal"), "book");
  assert.equal(helperAnswerAction("fit", "proof"), "help");
  assert.equal(helperAnswerAction("price", "proof"), "book");
});

/* ---------------- helpers ---------------- */

test("tap classification", () => {
  assert.equal(classifyTap({ href: "tel:+15415550148" }), "call");
  assert.equal(classifyTap({ text: "Book now" }), "book");
  assert.equal(classifyTap({ text: "Emergency dispatch" }), "emergency");
  assert.equal(classifyTap({ text: "Get my quote" }), "book");
  assert.equal(classifyTap({ text: "Call us" }), "call");
  assert.equal(classifyTap({ text: "Anything", dataCta: "emergency" }), "emergency");
  assert.equal(classifyTap({ text: "Read more" }), "other");
});

test("scroll reversal ignores jitter under 80px", () => {
  let state = { lastY: 0, extremeY: 0, direction: null as "up" | "down" | null };
  const feed = (y: number) => {
    const r = detectReversal(state, y);
    state = r.next;
    return r.reversed;
  };
  assert.equal(feed(400), null); // down
  assert.equal(feed(800), null);
  assert.equal(feed(760), null); // 40px back — jitter
  assert.equal(feed(700), "up"); // 100px back — real reversal
  assert.equal(feed(650), null);
  assert.equal(feed(800), "down");
});

test("timeline is capped", () => {
  const events: TimelineEvent[] = [];
  for (let i = 0; i < TIMELINE_LIMIT + 50; i++) pushEvent(events, { t: i, type: "activity" });
  assert.equal(events.length, TIMELINE_LIMIT);
  assert.equal(events[0].t, 50);
});

test("config overrides merge onto defaults", () => {
  const config = resolveIntentConfig({ minGapMs: 5_000, thresholds: { bookingDwellMs: 3_000 } });
  assert.equal(config.minGapMs, 5_000);
  assert.equal(config.thresholds.bookingDwellMs, 3_000);
  assert.equal(config.thresholds.exitIdleMs, DEFAULT_INTENT_CONFIG.thresholds.exitIdleMs);
  assert.equal(config.cooldownMs.likely_exit, DEFAULT_INTENT_CONFIG.cooldownMs.likely_exit);
});
