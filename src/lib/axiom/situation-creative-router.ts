/**
 * Deterministic situation → trade creative for `/t/{slug}` hero inlays and outbound copy pins.
 */

export const SITUATION_TAGS = [
  "weather_freeze",
  "dispatch_open",
  "dispatch_full",
  "missed_call_recovery",
  "completed_job_proof",
  "aged_quote_followup",
  "default",
] as const;

export type SituationTag = (typeof SITUATION_TAGS)[number];

export type TradeNiche = "plumbing" | "electrical" | "hvac" | "auto" | "barber" | "generic";

export type SituationRouterInput = {
  tradeNiche: string;
  querySituation?: string;
  utmCampaign?: string;
  channel?: string;
  weatherFreezeActive?: boolean;
  dispatchSlotsOpen?: boolean;
  missedCallRecovery?: boolean;
  completedJobProof?: boolean;
  agedQuoteFollowUp?: boolean;
};

export type SituationCreativePack = {
  situationTag: SituationTag;
  headline: string;
  subhead: string;
  /** Pre-approved hero / collage template key for studio + social. */
  mediaTemplateId: string;
  ctaLabel: string;
};

const QUERY_TAG_MAP: Record<string, SituationTag> = {
  weather_freeze: "weather_freeze",
  freeze: "weather_freeze",
  dispatch_open: "dispatch_open",
  open_slots: "dispatch_open",
  dispatch_full: "dispatch_full",
  full_dispatch: "dispatch_full",
  missed_call: "missed_call_recovery",
  missed_call_recovery: "missed_call_recovery",
  completed_job: "completed_job_proof",
  job_proof: "completed_job_proof",
  aged_quote: "aged_quote_followup",
  quote_followup: "aged_quote_followup",
};

function normalizeTrade(raw: string): TradeNiche {
  const n = raw.toLowerCase();
  if (/plumb|drain|sewer/.test(n)) return "plumbing";
  if (/elect|panel|wiring/.test(n)) return "electrical";
  if (/hvac|heat|cool|furnace/.test(n)) return "hvac";
  if (/auto|mechanic/.test(n)) return "auto";
  if (/barber|salon|beauty/.test(n)) return "barber";
  return "generic";
}

function queryTag(input: SituationRouterInput): SituationTag | null {
  const raw = (input.querySituation ?? "").trim().toLowerCase();
  if (raw && QUERY_TAG_MAP[raw]) return QUERY_TAG_MAP[raw];
  const camp = (input.utmCampaign ?? "").toLowerCase();
  if (/freeze|frozen|pipe_burst|winter/.test(camp)) return "weather_freeze";
  if (/missed.?call|vm_recovery/.test(camp)) return "missed_call_recovery";
  if (/quote_follow|aged_quote/.test(camp)) return "aged_quote_followup";
  if (/dispatch_open|same_day/.test(camp)) return "dispatch_open";
  if (/dispatch_full|waitlist/.test(camp)) return "dispatch_full";
  if (/proof|before_after|review/.test(camp)) return "completed_job_proof";
  return null;
}

/** Priority-ordered deterministic resolver (explicit query/utm beats inferred flags). */
export function resolveSituationTag(input: SituationRouterInput): SituationTag {
  const explicit = queryTag(input);
  if (explicit) return explicit;
  if (input.missedCallRecovery || input.channel === "sms_missed" || input.channel === "voice_missed") {
    return "missed_call_recovery";
  }
  if (input.weatherFreezeActive) return "weather_freeze";
  if (input.agedQuoteFollowUp) return "aged_quote_followup";
  if (input.dispatchSlotsOpen === false) return "dispatch_full";
  if (input.dispatchSlotsOpen === true) return "dispatch_open";
  if (input.completedJobProof) return "completed_job_proof";
  return "default";
}

type TemplateRow = Omit<SituationCreativePack, "situationTag">;

const TEMPLATES: Record<TradeNiche, Partial<Record<SituationTag, TemplateRow>>> = {
  plumbing: {
    weather_freeze: {
      headline: "Frozen pipe season — same-day thaw & burst repair",
      subhead: "Licensed crew on call when temps drop. We protect lines before they split.",
      mediaTemplateId: "plumbing_freeze_hero_v1",
      ctaLabel: "Book freeze protection",
    },
    dispatch_open: {
      headline: "Dispatch open today — reserve your arrival window",
      subhead: "Technicians routing now. Pick a slot before the board fills.",
      mediaTemplateId: "plumbing_dispatch_open_v1",
      ctaLabel: "Grab open slot",
    },
    dispatch_full: {
      headline: "Board is full — join the priority waitlist",
      subhead: "We hold overflow slots for emergencies and returning customers.",
      mediaTemplateId: "plumbing_dispatch_wait_v1",
      ctaLabel: "Join waitlist",
    },
    missed_call_recovery: {
      headline: "Sorry we missed you — tap to hold your line",
      subhead: "Your message is queued. Confirm callback or book online in one tap.",
      mediaTemplateId: "plumbing_missed_call_v1",
      ctaLabel: "Confirm callback",
    },
    completed_job_proof: {
      headline: "Just finished on your block — see the work",
      subhead: "Real jobs, real photos. Ask about neighbor pricing on the next visit.",
      mediaTemplateId: "plumbing_proof_gallery_v1",
      ctaLabel: "View proof",
    },
    aged_quote_followup: {
      headline: "Your quote is still on file — lock pricing today",
      subhead: "Material costs shift weekly. Approve now to keep your estimate honored.",
      mediaTemplateId: "plumbing_quote_followup_v1",
      ctaLabel: "Approve quote",
    },
    default: {
      headline: "Local plumbing — book online or call dispatch",
      subhead: "Drain, water heater, and emergency service with clear arrival windows.",
      mediaTemplateId: "plumbing_default_hero_v1",
      ctaLabel: "Book service",
    },
  },
  electrical: {
    weather_freeze: {
      headline: "Storm & freeze loads — panel-safe emergency service",
      subhead: "We restore heat circuits and tripped panels when weather hits hardest.",
      mediaTemplateId: "electrical_freeze_panel_v1",
      ctaLabel: "Request electrician",
    },
    dispatch_open: {
      headline: "Open dispatch windows this week",
      subhead: "Reserve a licensed electrician before after-hours rates kick in.",
      mediaTemplateId: "electrical_dispatch_open_v1",
      ctaLabel: "Reserve slot",
    },
    dispatch_full: {
      headline: "Crew calendar full — priority list for outages",
      subhead: "No power gets bumped ahead when safety risk is confirmed.",
      mediaTemplateId: "electrical_dispatch_wait_v1",
      ctaLabel: "Outage priority",
    },
    missed_call_recovery: {
      headline: "We saw your missed call — reply to hold dispatch",
      subhead: "Confirm details or book a visit without waiting on hold.",
      mediaTemplateId: "electrical_missed_call_v1",
      ctaLabel: "Hold my spot",
    },
    completed_job_proof: {
      headline: "Panel upgrade complete — see the install",
      subhead: "Permit-ready work with photos you can share with your insurer.",
      mediaTemplateId: "electrical_proof_gallery_v1",
      ctaLabel: "See install",
    },
    aged_quote_followup: {
      headline: "Your electrical quote expires soon",
      subhead: "Lock parts and labor before supplier pricing moves again.",
      mediaTemplateId: "electrical_quote_followup_v1",
      ctaLabel: "Lock quote",
    },
    default: {
      headline: "Licensed electrical — book or call dispatch",
      subhead: "Panel, EV, and emergency outage service with upfront windows.",
      mediaTemplateId: "electrical_default_hero_v1",
      ctaLabel: "Book electrician",
    },
  },
  hvac: {
    default: {
      headline: "HVAC service on your schedule",
      subhead: "Heat, AC, and maintenance with clear arrival windows.",
      mediaTemplateId: "hvac_default_hero_v1",
      ctaLabel: "Book HVAC",
    },
  },
  auto: {
    default: {
      headline: "Auto repair — book bay time online",
      subhead: "Diagnostics and fleet-friendly scheduling.",
      mediaTemplateId: "auto_default_hero_v1",
      ctaLabel: "Book bay",
    },
  },
  barber: {
    default: {
      headline: "Book your chair",
      subhead: "Walk-ins welcome when chairs open.",
      mediaTemplateId: "barber_default_hero_v1",
      ctaLabel: "Book chair",
    },
  },
  generic: {
    default: {
      headline: "Book service online",
      subhead: "Clear pricing and fast scheduling.",
      mediaTemplateId: "generic_default_hero_v1",
      ctaLabel: "Book now",
    },
  },
};

const GENERIC_FALLBACK: TemplateRow = TEMPLATES.generic.default!;

export function selectSituationCreative(input: SituationRouterInput): SituationCreativePack {
  const situationTag = resolveSituationTag(input);
  const trade = normalizeTrade(input.tradeNiche);
  const table = TEMPLATES[trade] ?? TEMPLATES.generic;
  const row = table[situationTag] ?? table.default ?? GENERIC_FALLBACK;
  return { situationTag, ...row };
}

export function isSituationTag(value: string): value is SituationTag {
  return (SITUATION_TAGS as readonly string[]).includes(value);
}