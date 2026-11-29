/**
 * Behavioral storefront triggers + 5-step Consultative Crisis Closer.
 * Pure module — no I/O.
 */

import { toE164 } from "./notify-target.ts";
import { isInsidePlatformSendWindow, PLATFORM_TIME_ZONE } from "./platform-guards.ts";

export const LEAD_SALES_STAGES = [
  "empathy_triage",
  "free_safety_steps",
  "consequence_framing",
  "booking_window",
  "priority_hold_or_close",
] as const;

export type LeadSalesStage = (typeof LEAD_SALES_STAGES)[number];

export const PRIORITY_HOLD_MS = 15 * 60 * 1000;
export const BEHAVIORAL_DWELL_MS = 12_000;
export const BEHAVIORAL_SCROLL_RATIO = 0.42;

export type BehavioralReason = "dwell" | "scroll" | "exit_intent" | "after_hours";

export type BehavioralTriggerInput = {
  dwellMs?: number;
  scrollRatio?: number;
  exitIntent?: boolean;
  now?: Date;
  timeZone?: string;
};

export type BehavioralTriggerResult = {
  fire: boolean;
  reasons: BehavioralReason[];
  afterHours: boolean;
};

export type CrisisDiagnostic = "leak" | "no_water" | "no_heat" | "electrical" | "cosmetic" | "unknown";

export type CrisisCloserInput = {
  shopName: string;
  niche?: string;
  phone?: string;
  cities?: string[];
  message: string;
  guestName?: string;
  guestPhone?: string;
  stage?: LeadSalesStage | string;
};

export type CrisisCloserTurn = {
  intent: "answer" | "need_contact" | "book" | "hold";
  reply: string;
  guestName: string;
  guestPhone: string;
  service: string;
  leadSalesStage: LeadSalesStage;
  holdUntilIso: string | null;
  askedForContact: boolean;
  danger: boolean;
};

export const CRISIS_CLOSER_SYSTEM_RULES = `Follow the Consultative Crisis Closer in order:
1) Empathy + diagnostic triage (leak, no-water, no-heat, trip, cosmetic). If gas, fire, CO, or flooding into electrics, tell them to call local emergency services first.
2) Give 1–3 free safety / damage-control steps BEFORE asking for name, phone, or address.
3) Frame delayed-repair risk ethically — no scare tactics, no fake prices or credentials.
4) Offer two arrival windows, then collect contact and book. Owner gets SMS/email.
5) On price/comparison hesitation, hold a 15-minute tentative priority slot — never bully.`;

function extractPhone(message: string): string {
  const match = message.match(/(?:\+?1[-.\s]*)?\(?\d{3}\)?[-.\s]*\d{3}[-.\s]*\d{4}/);
  return match ? toE164(match[0]) || "" : "";
}

function extractName(message: string): string {
  const intro = message.match(/\b(?:i(?:['’]?m| am)|my name is|this is)\s+([A-Za-z][A-Za-z' -]{1,40})/i);
  if (intro?.[1]) return clean(intro[1], 80);
  const booked = message.match(/\bbook(?:\s+me)?\s+([A-Za-z][A-Za-z']{1,40})\b/i);
  const token = booked?.[1] || "";
  if (/^(me|us|a|an|the|for|my)$/i.test(token)) return "";
  return clean(token, 80);
}

function serviceHint(message: string): string {
  const lower = message.toLowerCase();
  if (/\b(panel|breaker|outage|wiring|electric)/i.test(lower)) return "Electrical visit";
  if (/\b(furnace|ac|hvac|heat|cool|air)/i.test(lower)) return "HVAC visit";
  if (/\b(leak|drain|pipe|plumb|water heater|toilet)/i.test(lower)) return "Plumbing visit";
  if (/\b(emergency|asap|right now)\b/i.test(lower)) return "Emergency dispatch";
  return "Booked visit";
}

function wantsBook(message: string): boolean {
  return /\b(book|schedule|appointment|dispatch|send (?:a )?tech|come out)\b/i.test(message);
}

function clean(value: string | undefined, max: number): string {
  return String(value ?? "")
    .replace(/[\u0000-\u001f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

export function isLeadSalesStage(value: unknown): value is LeadSalesStage {
  return typeof value === "string" && (LEAD_SALES_STAGES as readonly string[]).includes(value);
}

export function parseLeadSalesStage(value: unknown): LeadSalesStage {
  return isLeadSalesStage(value) ? value : "empathy_triage";
}

export function evaluateBehavioralTrigger(input: BehavioralTriggerInput = {}): BehavioralTriggerResult {
  const now = input.now ?? new Date();
  const timeZone = input.timeZone ?? PLATFORM_TIME_ZONE;
  const afterHours = !isInsidePlatformSendWindow(now, timeZone);
  const reasons: BehavioralReason[] = [];
  if ((input.dwellMs ?? 0) >= BEHAVIORAL_DWELL_MS) reasons.push("dwell");
  if ((input.scrollRatio ?? 0) >= BEHAVIORAL_SCROLL_RATIO) reasons.push("scroll");
  if (input.exitIntent) reasons.push("exit_intent");
  if (afterHours) reasons.push("after_hours");
  return { fire: reasons.length > 0, reasons, afterHours };
}

export function detectCrisisDiagnostic(message: string): CrisisDiagnostic {
  const text = message.toLowerCase();
  if (/\b(leak|burst|overflow|flood|clog|drain|toilet|pipe|water heater)\b/.test(text)) return "leak";
  if (/\b(no water|shut off|dry tap)\b/.test(text)) return "no_water";
  if (/\b(no heat|furnace|freezing|ac.?out|no air)\b/.test(text)) return "no_heat";
  if (/\b(panel|breaker|outage|spark|wiring|electric|tripped)\b/.test(text)) return "electrical";
  if (/\b(cosmetic|quote only|estimate|remodel)\b/.test(text)) return "cosmetic";
  return "unknown";
}

export function isImmediateDanger(message: string): boolean {
  return /\b(gas leak|smell gas|carbon monoxide|\bco\b|fire|flames|sparks? into water|flood(?:ing)? (?:into|near) (?:electric|panel|outlet))\b/i.test(
    message,
  );
}

export function isPriceOrCompareObjection(message: string): boolean {
  return /\b(too (?:much|expensive)|think about it|get (?:other )?quotes?|comparing|maybe later|not sure|shop around|cheaper)\b/i.test(
    message,
  );
}

export function safetyStepsFor(diagnostic: CrisisDiagnostic, niche?: string): string[] {
  const trade = (niche || "").toLowerCase();
  if (diagnostic === "electrical" || trade.includes("electric")) {
    return [
      "If a breaker keeps tripping, leave it off — do not keep resetting it.",
      "Stay clear of wet outlets and unplug only what you can reach dry-handed.",
      "Keep kids and pets away from the panel until a tech confirms it is safe.",
    ];
  }
  if (diagnostic === "no_heat" || trade.includes("hvac")) {
    return [
      "Set the thermostat to heat and replace a dead filter if you can reach it safely.",
      "Do not run a gas furnace if you smell exhaust or hear a rumble that is not normal.",
      "Close unused rooms so the remaining heat holds until a tech arrives.",
    ];
  }
  if (diagnostic === "no_water") {
    return [
      "Check the main shutoff so a hidden break is not dumping water into the slab.",
      "Skip the water heater if it is making popping or scalding sounds — leave it off.",
      "Bag ice and keep one sink empty so the crew can test pressure fast.",
    ];
  }
  return [
    "If water is moving, hit the main shutoff (usually at the street or where the line enters).",
    "Do not use the garbage disposal or flush if a drain is backing up.",
    "Move rugs and electronics off the wet area — standing water finds subfloor fast.",
  ];
}

export function consequenceLine(diagnostic: CrisisDiagnostic): string {
  if (diagnostic === "electrical") {
    return "A tripped breaker that keeps coming back is how hidden heat builds in a wall. Waiting overnight is how a small fault becomes a fire call.";
  }
  if (diagnostic === "no_heat") {
    return "Pipes and people both take damage below freezing. A few hours of no heat is recoverable; a night of it is usually a bigger repair.";
  }
  if (diagnostic === "no_water") {
    return "No water often means a break you cannot see. The longer it runs, the more slab or crawlspace you pay to dry.";
  }
  if (diagnostic === "cosmetic") {
    return "A small finish issue rarely becomes an emergency — still worth a window so it does not sit on the punch list for weeks.";
  }
  return "Active water is how mold and subfloor damage start. Same-day stop is usually cheaper than a dry-out.";
}

function twoWindowsCopy(): string {
  return "We can hold a next-up window this afternoon or the first morning slot. A real dispatcher confirms — we never invent an exact time.";
}

export function holdUntilIso(now = new Date()): string {
  return new Date(now.getTime() + PRIORITY_HOLD_MS).toISOString();
}

function askedContactTooEarly(reply: string, stage: LeadSalesStage): boolean {
  if (stage === "booking_window" || stage === "priority_hold_or_close") return false;
  return /\b(mobile|callback number|name and a|your name)\b/i.test(reply);
}

export function handleCrisisCloserTurn(input: CrisisCloserInput, now = new Date()): CrisisCloserTurn {
  const message = clean(input.message, 500);
  const guestName = clean(input.guestName, 80) || extractName(message);
  const guestPhone = clean(input.guestPhone, 28) || extractPhone(message);
  const service = serviceHint(message);
  const shop = clean(input.shopName, 80) || "the shop";
  const diagnostic = detectCrisisDiagnostic(message) !== "unknown"
    ? detectCrisisDiagnostic(message)
    : detectCrisisDiagnostic(input.niche || "");
  const stage = parseLeadSalesStage(input.stage);
  const tips = safetyStepsFor(diagnostic, input.niche).slice(0, 3).map((line, i) => `${i + 1}. ${line}`).join(" ");

  const base = {
    guestName,
    guestPhone,
    service,
    holdUntilIso: null as string | null,
    askedForContact: false,
    danger: false,
  };

  if (isImmediateDanger(message)) {
    return {
      ...base,
      intent: "answer",
      danger: true,
      leadSalesStage: "empathy_triage",
      reply: `That can be dangerous. Call local emergency services now, then stay clear. ${shop} can take a follow-up visit after it is safe — we will not ask for your number until you are out of harm's way.`,
    };
  }

  const hoursOnly =
    stage === "empathy_triage" &&
    diagnostic === "unknown" &&
    !wantsBook(message) &&
    /\b(hours?|open|when are you|area|cities?|licensed|insured)\b/i.test(message) &&
    !/\b(leak|heat|breaker|fix|help|emergency)\b/i.test(message);
  if (hoursOnly) {
    return {
      ...base,
      intent: "answer",
      leadSalesStage: "empathy_triage",
      reply: `${shop} takes bookings around the clock on this page. After-hours jobs still go to dispatch.`,
    };
  }

  if (stage === "empathy_triage") {
    if (diagnostic === "unknown") {
      return {
        ...base,
        intent: "answer",
        leadSalesStage: "empathy_triage",
        reply: `Sorry you are dealing with this — that is a miserable way to spend an evening. Is it a leak, no water, no heat, a tripped breaker, or something we can schedule as a normal visit?`,
      };
    }
    return {
      ...base,
      intent: "answer",
      leadSalesStage: "free_safety_steps",
      reply: `That sounds rotten — we will treat it as ${service.toLowerCase()}. Before any paperwork, do this now: ${tips}`,
    };
  }

  if (stage === "free_safety_steps") {
    return {
      ...base,
      intent: "answer",
      leadSalesStage: "consequence_framing",
      reply: `${consequenceLine(diagnostic)} None of that is a scare pitch — it is the usual cost of waiting. ${twoWindowsCopy()}`,
    };
  }

  if (stage === "consequence_framing" || stage === "booking_window") {
    if (isPriceOrCompareObjection(message)) {
      const until = holdUntilIso(now);
      return {
        ...base,
        intent: "hold",
        leadSalesStage: "priority_hold_or_close",
        holdUntilIso: until,
        reply: `Fair — compare if you need to. I will hold a tentative priority window for 15 minutes (until ${new Date(until).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}) without locking live inventory. Reply yes plus a name and mobile if you want that seat.`,
        askedForContact: true,
      };
    }

    const readyToBook = Boolean(guestPhone && guestName.length >= 2);
    if (readyToBook && (wantsBook(message) || stage === "booking_window" || stage === "consequence_framing")) {
      return {
        ...base,
        intent: "book",
        leadSalesStage: "booking_window",
        askedForContact: false,
        reply: `Locked a request for ${guestName} — ${service}. ${shop} will text and email the owner desk now. Keep those safety steps in place until the tech rolls up.`,
      };
    }

    return {
      ...base,
      intent: "need_contact",
      leadSalesStage: "booking_window",
      askedForContact: true,
      reply: `${twoWindowsCopy()} If that works, send your name and a mobile (example: Ada 541-555-0148) and we alert ${shop} immediately.`,
    };
  }

  if (isPriceOrCompareObjection(message)) {
    const until = holdUntilIso(now);
    return {
      ...base,
      intent: "hold",
      leadSalesStage: "priority_hold_or_close",
      holdUntilIso: until,
      askedForContact: true,
      reply: `Still holding a 15-minute priority seat — no pressure. Name and mobile whenever you are ready.`,
    };
  }

  if (guestPhone && guestName.length >= 2) {
    return {
      ...base,
      intent: "book",
      leadSalesStage: "booking_window",
      reply: `Locked a request for ${guestName} — ${service}. ${shop} will text and email the owner desk now.`,
    };
  }

  return {
    ...base,
    intent: "need_contact",
    leadSalesStage: "priority_hold_or_close",
    askedForContact: true,
    holdUntilIso: holdUntilIso(now),
    reply: `Priority hold is still open for 15 minutes. Send a name and mobile to keep it, or let it lapse — no hard feelings.`,
  };
}

/** Guard used in tests: stages before booking_window never solicit contact. */
export function closerAsksForContactTooEarly(turn: CrisisCloserTurn): boolean {
  return turn.askedForContact && (turn.leadSalesStage === "empathy_triage" || turn.leadSalesStage === "free_safety_steps");
}

export function assertCloserEthics(turn: CrisisCloserTurn): boolean {
  return !askedContactTooEarly(turn.reply, turn.leadSalesStage) && !closerAsksForContactTooEarly(turn);
}
