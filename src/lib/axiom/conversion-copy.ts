import {
  renderEmergencyPlumbingEmail,
  renderEmergencyPlumbingSms,
} from "./emergency-plumbing-outreach.ts";
import {
  fillProofFirstTemplate,
  PROOF_FIRST_EMAIL_BODY,
  PROOF_FIRST_EMAIL_SUBJECT,
  PROOF_FIRST_SMS,
} from "./outreach-proof-first.ts";
import {
  businessNameOnFile,
  outreachBusinessDisplay,
  outreachEmailOpeningLine,
  scrubUnresolvedOutreachPlaceholders,
} from "./outreach-addressing.ts";

/**
 * Signal-driven conversion copy for Axiom outreach and the tenant Autopilot engine.
 *
 * Every helper returns strict printable ASCII (plus "\n"): no emojis, no curly quotes,
 * no em dashes, no GSM-7 extension characters. That keeps Twilio SMS on the 160-char
 * GSM-7 segment budget instead of the 70-char UCS-2 budget, and keeps cold email plain text.
 *
 * Pure module: no DB, env, or network imports so it runs under `node --test`.
 */

export const CONVERSION_NICHES = ["plumbing", "electrical", "barber", "auto", "tattoo", "default"] as const;
export type ConversionNiche = (typeof CONVERSION_NICHES)[number];

export const SMS_SEGMENT_CHARS = 160;
export const TOUCH1_MAX_WORDS = 180;
export const FOLLOW_UP_MAX_WORDS = 70;
export const SOCIAL_CAPTION_MAX_CHARS = 420;
export const REACTIVATION_MIN_DAYS = 180;

const UNICODE_TO_ASCII: Array<[RegExp, string]> = [
  [/[‘’‚‛′´]/g, "'"],
  [/[“”„‟″]/g, '"'],
  [/[‐-―−]/g, "-"],
  [/…/g, "..."],
  [/[·•‧]/g, "-"],
  [/[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g, " "],
  [/[\u200B-\u200D\u2060\uFEFF]/g, ""],
];

/**
 * Force GSM-7-safe printable ASCII. Smart punctuation is mapped, everything else outside
 * 0x20-0x7E (emojis, accents, control chars) is dropped. GSM-7 extension chars
 * (`[]{}\^~|` and backtick, which costs 2 septets or is unsupported) are removed too.
 */
export function toGsmAscii(input: string): string {
  let out = String(input ?? "").normalize("NFKD");
  for (const [pattern, replacement] of UNICODE_TO_ASCII) out = out.replace(pattern, replacement);
  out = out.replace(/\r\n?/g, "\n");
  out = out.replace(/[^\x20-\x7E\n]/g, "");
  out = out.replace(/[`[\]{}\\^~|]/g, "");
  return out
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function isGsmAscii(text: string): boolean {
  return /^[\x20-\x7E\n]*$/.test(text) && !/[`[\]{}\\^~|]/.test(text);
}

export function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

/** Single-line, ASCII-safe field with a hard length cap. */
function field(value: string | null | undefined, max = 60): string {
  return toGsmAscii(String(value ?? "")).replace(/\s+/g, " ").trim().slice(0, max).trim();
}

/**
 * Conversational business name: drops taglines after " - ", "|", ":", ",", "(" and legal
 * suffixes, then caps at a word boundary. "Cascade Plumbing - Drain & Rooter LLC" -> "Cascade Plumbing".
 */
export function shortBusinessName(value: string | null | undefined, max = 32): string {
  const clean = field(value, 120);
  const head = clean.split(/\s+[-|:]\s+|\s*[|,(]\s*/)[0] || clean;
  const noSuffix = head.replace(/\s+(llc|l\.l\.c\.|inc\.?|co\.?|corp\.?|ltd\.?)$/i, "").trim() || head;
  return clipWords(noSuffix, max);
}

function clipWords(value: string, max: number): string {
  if (value.length <= max) return value;
  const cut = value.slice(0, max + 1);
  const space = cut.lastIndexOf(" ");
  return (space > 3 ? cut.slice(0, space) : value.slice(0, max)).trim();
}

function firstToken(value: string | null | undefined): string {
  return field(value, 40).split(" ")[0] || "";
}

function tradeNicheLabel(niche: ConversionNiche): string {
  switch (niche) {
    case "plumbing":
      return "plumbing";
    case "electrical":
      return "electrical";
    case "barber":
      return "barber";
    case "auto":
      return "auto repair";
    case "tattoo":
      return "tattoo";
    default:
      return "trade";
  }
}

function firstNameOrTeam(firstName: string | null | undefined, business: string): string {
  return firstToken(firstName) || `${shortBusinessName(business) || "team"}`;
}

export function normalizeConversionNiche(raw: string | null | undefined): ConversionNiche {
  const key = String(raw ?? "").toLowerCase();
  if (key.includes("plumb") || key.includes("drain") || key.includes("rooter")) return "plumbing";
  if (key.includes("electric")) return "electrical";
  if (key.includes("barber") || key.includes("salon") || key.includes("fade")) return "barber";
  if (key.includes("auto") || key.includes("mechanic") || key.includes("car") || key.includes("tire")) return "auto";
  if (key.includes("tattoo") || key.includes("ink") || key.includes("piercing")) return "tattoo";
  return "default";
}

type NicheHooks = {
  /** Where the owner is when the phone rings unanswered. */
  busy: string;
  /** Who the lost caller calls next. */
  competitor: string;
  /** Single job big enough to justify a year of Axiom. */
  roiJob: string;
  /** Short form of roiJob for SMS. */
  roiShort: string;
  /** Typical ticket for one missed call (illustrative, used as "about $X"). */
  jobValue: number;
  /** What one missed call is ("emergency call", "cut"). */
  jobNoun: string;
  /** Local pain hook for social captions; `{city}` is substituted. */
  painHook: string;
  /** What CHECK gets the reader. */
  checkOffer: string;
  /** Default noun for reactivation when lastService is blank. */
  service: string;
};

export const NICHE_HOOKS: Record<ConversionNiche, NicheHooks> = {
  plumbing: {
    busy: "under a sink",
    competitor: "the next plumber on Google",
    roiJob: "one emergency water heater or burst pipe job",
    roiShort: "one water heater job",
    jobValue: 450,
    jobNoun: "emergency call",
    painHook: "{city} homeowners: that slow drain or warm spot on the floor is usually a leak warning, not a quirk.",
    checkOffer: "a quick leak and water heater check",
    service: "plumbing service",
  },
  electrical: {
    busy: "up in a panel",
    competitor: "the next electrician on Google",
    roiJob: "one emergency panel or service call",
    roiShort: "one panel call",
    jobValue: 400,
    jobNoun: "service call",
    painHook: "{city} homeowners: flickering lights and warm outlets are your panel asking for help.",
    checkOffer: "a quick panel and outlet safety check",
    service: "electrical work",
  },
  barber: {
    busy: "mid-fade",
    competitor: "the next shop with an open chair",
    roiJob: "a handful of rescued regulars",
    roiShort: "a few rescued regulars",
    jobValue: 45,
    jobNoun: "cut",
    painHook: "{city}: if you are three weeks past your last cut, everyone can tell.",
    checkOffer: "the next open chair this week",
    service: "cut",
  },
  auto: {
    busy: "under a car",
    competitor: "the next shop on Google",
    roiJob: "one brake or transmission job",
    roiShort: "one brake job",
    jobValue: 500,
    jobNoun: "repair",
    painHook: "{city} drivers: that new squeal or dash light gets more expensive every mile.",
    checkOffer: "a quick diagnostic slot",
    service: "service",
  },
  tattoo: {
    busy: "mid-session",
    competitor: "the next studio on Instagram",
    roiJob: "one full-day session",
    roiShort: "one full-day session",
    jobValue: 300,
    jobNoun: "session",
    painHook: "{city}: that piece you keep saving to your phone is not going to book itself.",
    checkOffer: "open consult times this month",
    service: "session",
  },
  default: {
    busy: "on a job",
    competitor: "the next business on Google",
    roiJob: "one emergency job",
    roiShort: "one emergency job",
    jobValue: 350,
    jobNoun: "job",
    painHook: "{city}: small problems turn into big bills when nobody catches them early.",
    checkOffer: "a quick check and quote",
    service: "service",
  },
};

export function nicheHooks(niche: string | null | undefined): NicheHooks {
  return NICHE_HOOKS[normalizeConversionNiche(niche)];
}

export const OUTREACH_SIGNOFF = "- Eric, Axiom";

/** Conservative missed-call count used for the "this week" loss line. */
export const LOSS_CALLS_PER_WEEK = 3;

/**
 * Pricing wedge. Flat per shop, so it beats per-user plans (Jobber, Housecall Pro) and
 * per-tech contracts (ServiceTitan) without naming competitor prices we cannot keep current.
 */
export const PRICING_WEDGE =
  "$1 for 2 weeks - or until Axiom proves itself. Then $150/mo flat, or $1,500 to own it forever.";

export function money(value: number): string {
  return `$${Math.round(value).toLocaleString("en-US")}`;
}

export function weeklyLoss(hooks: Pick<NicheHooks, "jobValue">, calls = LOSS_CALLS_PER_WEEK): string {
  return money(hooks.jobValue * calls);
}

export type OutreachTouch = {
  subject: string;
  /** Plain-text email body (no HTML). */
  text: string;
};

/**
 * Cold Touch 1: proof-first $1 / 2-week offer. Plain text, low-link.
 */
export function buildOutreachTouch1(input: {
  businessName: string;
  firstName?: string | null;
  city?: string | null;
  niche?: string | null;
  demoUrl?: string | null;
  leadId?: string | null;
}): OutreachTouch {
  const niche = normalizeConversionNiche(input.niche);
  if (niche === "plumbing") {
    const touch = renderEmergencyPlumbingEmail(1, {
      businessName: input.businessName,
      firstName: input.firstName,
      city: input.city,
      previewUrl: field(input.demoUrl, 400),
      leadId: field(input.leadId, 80) || field(input.businessName, 80),
    });
    return { subject: touch.subject, text: touch.text };
  }
  const hooks = nicheHooks(input.niche);
  const onFile = businessNameOnFile(input.businessName);
  const display = outreachBusinessDisplay(onFile, hooks.service);
  const city = field(input.city, 40);
  const owner = firstNameOrTeam(input.firstName, display);
  const filledSubject = fillProofFirstTemplate(PROOF_FIRST_EMAIL_SUBJECT, {
    business: display,
    owner,
    firstName: input.firstName,
    city,
    trade: tradeNicheLabel(niche),
    niche,
    url: field(input.demoUrl, 400),
    previewUrl: field(input.demoUrl, 400),
  });
  const filledBody = fillProofFirstTemplate(PROOF_FIRST_EMAIL_BODY, {
    business: display,
    owner,
    firstName: input.firstName,
    city,
    trade: tradeNicheLabel(niche),
    niche,
    url: field(input.demoUrl, 400),
    previewUrl: field(input.demoUrl, 400),
  });
  const subject = scrubUnresolvedOutreachPlaceholders(field(filledSubject, 200));
  const text = scrubUnresolvedOutreachPlaceholders(
    clampWords(toGsmAscii(filledBody), TOUCH1_MAX_WORDS),
  );
  return { subject, text };
}

/** Follow-up: ROI framing (one emergency job covers a year) + direct preview link. <= 70 words. */
export function buildOutreachFollowUp(input: {
  businessName: string;
  firstName?: string | null;
  niche?: string | null;
  demoUrl?: string | null;
  leadId?: string | null;
}): OutreachTouch {
  if (normalizeConversionNiche(input.niche) === "plumbing") {
    const touch = renderEmergencyPlumbingEmail(2, {
      businessName: input.businessName,
      firstName: input.firstName,
      previewUrl: field(input.demoUrl, 400),
      leadId: field(input.leadId, 80) || field(input.businessName, 80),
    });
    return { subject: touch.subject, text: touch.text };
  }
  const hooks = nicheHooks(input.niche);
  const onFile = businessNameOnFile(input.businessName);
  const display = outreachBusinessDisplay(onFile, hooks.service);
  const business = shortBusinessName(onFile) || display;
  const opening = outreachEmailOpeningLine(onFile, hooks.service);
  const url = field(input.demoUrl, 400);
  const lines = [
    opening,
    "",
    `Quick math: ${hooks.roiJob} can pay for a full year of Axiom. Every call you save after that is cash in your pocket, not voicemail.`,
    "",
    url ? `The ${business} page is live. Test it in 30 seconds: ${url}` : `The ${business} page is live. Test it in 30 seconds.`,
    "",
    "$1 for 14 days, then $150/mo flat. No per-user fees.",
    "",
    OUTREACH_SIGNOFF,
  ];
  const subject = scrubUnresolvedOutreachPlaceholders(field(`Re: missed calls at ${display}`, 120));
  const text = scrubUnresolvedOutreachPlaceholders(clampWords(toGsmAscii(lines.join("\n")), FOLLOW_UP_MAX_WORDS));
  return { subject, text };
}

/** Touch 3 (day 7 breakup): ongoing per-call loss + page still built + $1 + easy out. <= 70 words. */
export function buildOutreachTouch3(input: {
  businessName: string;
  firstName?: string | null;
  niche?: string | null;
  demoUrl?: string | null;
  leadId?: string | null;
}): OutreachTouch {
  if (normalizeConversionNiche(input.niche) === "plumbing") {
    const touch = renderEmergencyPlumbingEmail(3, {
      businessName: input.businessName,
      firstName: input.firstName,
      previewUrl: field(input.demoUrl, 400),
      leadId: field(input.leadId, 80) || field(input.businessName, 80),
    });
    return { subject: touch.subject, text: touch.text };
  }
  const hooks = nicheHooks(input.niche);
  const onFile = businessNameOnFile(input.businessName);
  const display = outreachBusinessDisplay(onFile, hooks.service);
  const business = shortBusinessName(onFile) || display;
  const opening = outreachEmailOpeningLine(onFile, hooks.service);
  const url = field(input.demoUrl, 400);
  const lines = [
    opening,
    "",
    `Last note from me. Every week the ${business} page sits, missed calls keep going to ${hooks.competitor}. That is about ${money(hooks.jobValue)} per ${hooks.jobNoun}.`,
    "",
    url ? `The page is still built and ready: ${url}` : "The page is still built and ready.",
    "",
    "$1 turns it on today. Not the right time? Reply no and I will stop writing.",
    "",
    OUTREACH_SIGNOFF,
  ];
  const subject = scrubUnresolvedOutreachPlaceholders(field(`Closing out the ${display} page`, 120));
  const text = scrubUnresolvedOutreachPlaceholders(clampWords(toGsmAscii(lines.join("\n")), FOLLOW_UP_MAX_WORDS));
  return { subject, text };
}

/** One-segment SMS version of Touch 1 for SMS-first leads (link kept, footer appended by sender). */
export function buildOutreachTouch1Sms(input: {
  businessName: string;
  firstName?: string | null;
  city?: string | null;
  niche?: string | null;
  demoUrl?: string | null;
  leadId?: string | null;
}): string {
  const niche = normalizeConversionNiche(input.niche);
  if (niche === "plumbing") {
    return renderEmergencyPlumbingSms({
      businessName: input.businessName,
      firstName: input.firstName,
      city: input.city,
      previewUrl: field(input.demoUrl, 400),
      leadId: field(input.leadId, 80) || field(input.businessName, 80),
    });
  }
  const onFile = businessNameOnFile(input.businessName);
  const display = outreachBusinessDisplay(onFile, nicheHooks(input.niche).service);
  return toGsmAscii(
    fillProofFirstTemplate(PROOF_FIRST_SMS, {
      business: display,
      owner: firstNameOrTeam(input.firstName, display),
      city: field(input.city, 40),
      trade: tradeNicheLabel(niche),
    }),
  );
}

/** One-segment SMS version of Touch 3 (breakup). */
export function buildOutreachTouch3Sms(input: {
  businessName: string;
  firstName?: string | null;
  niche?: string | null;
  demoUrl?: string | null;
}): string {
  const first = firstToken(input.firstName) || "Hi";
  const url = field(input.demoUrl, 400);
  const business = shortBusinessName(input.businessName) || "your shop";
  const variants: Array<(name: string) => string> = [
    // Never say "reply STOP" in the body: hasMessagingNotice() would then skip the full TCPA footer.
    (name) => `${first}, last text from me. The ${name} page is still built and ready. $1 turns it on today, or reply NO and I will close it out: ${url}`,
    (name) => `${first}, last text. The ${name} page is still ready. $1 turns it on, or reply NO: ${url}`,
  ];
  return fitVariants(variants, business, SMS_SEGMENT_CHARS + url.length);
}

/** One-segment SMS version of the ROI follow-up. */
export function buildOutreachFollowUpSms(input: {
  businessName: string;
  firstName?: string | null;
  niche?: string | null;
  demoUrl?: string | null;
}): string {
  const hooks = nicheHooks(input.niche);
  const first = firstToken(input.firstName) || "Hi";
  const url = field(input.demoUrl, 400);
  const business = shortBusinessName(input.businessName) || "your shop";
  const variants: Array<(name: string) => string> = [
    (name) =>
      `${first}, ${hooks.roiShort} can pay for a full year of Axiom. The ${name} page is live - test it in 30 sec. $1 to start, $150/mo flat: ${url}`,
    (name) => `${first}, ${hooks.roiShort} pays for a year of Axiom. ${name} page is live. $1 to start: ${url}`,
  ];
  return fitVariants(variants, business, SMS_SEGMENT_CHARS + url.length);
}

/**
 * Missed-call rescue ladder. The canonical script is 156 chars before the name, so it only
 * fits for very short names; longer names step down to tighter phrasings that keep the
 * apology, the job-site excuse, and the "Reply 1 for today or 2 for next available" ask.
 */
const MISSED_CALL_VARIANTS: Array<(tenant: string) => string> = [
  (t) =>
    `Hey, sorry we missed your call at ${t} - we're on a job site right now. Need urgent help today or want a quick quote? Reply 1 for today or 2 for next available.`,
  (t) =>
    `Sorry we missed your call at ${t} - we're on a job site right now. Urgent help today or a quick quote? Reply 1 for today or 2 for next available.`,
  (t) => `Sorry we missed your call at ${t} - we're on a job site. Urgent help or a quote? Reply 1 for today or 2 for next available.`,
];

/** Missed-call rescue text. Always <= 160 GSM-7 chars. */
export function buildTenantMissedCallSms(input: { tenantName: string }): string {
  const name = shortBusinessName(input.tenantName, 40) || "our shop";
  return fitVariants(MISSED_CALL_VARIANTS, name, SMS_SEGMENT_CHARS);
}

/** Past-customer check-in for jobs >= 180 days old. Always <= 160 GSM-7 chars. */
export function buildTenantReactivationSms(input: {
  customerFirst?: string | null;
  ownerName?: string | null;
  tenantName: string;
  lastService?: string | null;
  niche?: string | null;
}): string {
  const first = firstToken(input.customerFirst);
  const owner = firstToken(input.ownerName);
  const tenant = shortBusinessName(input.tenantName, 40) || "the shop";
  const service = field(input.lastService, 40) || nicheHooks(input.niche).service;
  const hi = first ? `Hi ${first}` : "Hi";
  const from = (t: string) => (owner ? `${owner} at ${t}` : t);
  const variants: Array<(t: string) => string> = [
    (t) =>
      `${hi}, it's ${from(t)}. It has been a while since your ${service}. Want a quick check-in before anything turns into a bigger problem? Reply YES and we will find a time.`,
    (t) => `${hi}, it's ${from(t)}. It has been a while since your ${service}. Want a quick check-in? Reply YES and we will find a time.`,
    (t) => `${hi}, it's ${from(t)}. Time for a check-in on your ${service}? Reply YES and we will find a time.`,
    (t) => `${hi}, it's ${t}. Time for a check-in? Reply YES and we will find a time.`,
  ];
  return fitVariants(variants, tenant, SMS_SEGMENT_CHARS);
}

/**
 * 3-part social caption for the weekly staged queue:
 * Local Pain Hook -> Proof-of-Work -> Keyword Micro-CTA ("Text CHECK to ...").
 * Keeps a ": " in the hook so the approval desk "swap" action can splice an alt-cut label.
 */
export function buildTenantSocialProofCaption(input: {
  tenantName: string;
  city?: string | null;
  niche?: string | null;
  tenantPhone?: string | null;
  proofSummary?: string | null;
  bookUrl?: string | null;
  /** Live demand signal (NOAA alert, seasonal spike). When present it replaces the evergreen pain hook. */
  signalHeadline?: string | null;
}): string {
  const hooks = nicheHooks(input.niche);
  const signal = field(input.signalHeadline, 120).replace(/[.\s]+$/, "");
  const tenant = shortBusinessName(input.tenantName, 48) || "our crew";
  const city = field(input.city, 40) || "Locals";
  const proof = field(input.proofSummary, 160).replace(/[.\s]+$/, "");
  const phone = field(input.tenantPhone, 24);
  const url = field(input.bookUrl, 200);
  const hook = signal ? `${city} heads-up: ${signal}.` : hooks.painHook.replace("{city}", city);
  const proofLine = proof ? `Proof of work: ${proof} - done by ${tenant}.` : `Proof of work: another job done right by ${tenant}.`;
  const cta = phone
    ? `Text CHECK to ${phone} for ${hooks.checkOffer}.`
    : url
      ? `Tap to book ${hooks.checkOffer}: ${url}`
      : `Message us CHECK for ${hooks.checkOffer}.`;
  const parts = [hook, proofLine, cta];
  if (phone && url) parts.push(url);
  let caption = toGsmAscii(parts.join("\n\n"));
  if (caption.length > SOCIAL_CAPTION_MAX_CHARS) {
    caption = toGsmAscii([hook, proofLine.slice(0, 140), cta].join("\n\n")).slice(0, SOCIAL_CAPTION_MAX_CHARS);
  }
  return caption;
}

/** Pretty-print an E.164 / 10-digit US number as 503-555-0100 for captions (ASCII only). */
export function formatCaptionPhone(raw: string | null | undefined): string {
  const digits = String(raw ?? "").replace(/\D/g, "");
  const national = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  if (national.length !== 10) return "";
  return `${national.slice(0, 3)}-${national.slice(3, 6)}-${national.slice(6)}`;
}

/** Days since a past job; NaN-safe (returns -1 for unparseable dates). */
export function daysSinceJob(jobAt: string | Date | null | undefined, now: Date = new Date()): number {
  if (!jobAt) return -1;
  const at = jobAt instanceof Date ? jobAt : new Date(jobAt);
  if (Number.isNaN(at.getTime())) return -1;
  return Math.floor((now.getTime() - at.getTime()) / 86_400_000);
}

export function isReactivationDue(
  jobAt: string | Date | null | undefined,
  now: Date = new Date(),
  minDays = REACTIVATION_MIN_DAYS,
): boolean {
  return daysSinceJob(jobAt, now) >= minDays;
}

/** Shrink the substituted name until the rendered text fits `max` chars. */
function fitName(render: (name: string) => string, name: string, max: number): string {
  let words = name.split(" ").filter(Boolean);
  let text = toGsmAscii(render(words.join(" ")));
  while (text.length > max && words.length > 1) {
    words = words.slice(0, -1);
    text = toGsmAscii(render(words.join(" ")));
  }
  return text.length > max ? text.slice(0, max) : text;
}

/**
 * Try each variant with the full name first (most persuasive copy wins), then each variant
 * with the name trimmed to a short floor, and finally hard-cut the tightest variant.
 */
function fitVariants(renders: Array<(name: string) => string>, name: string, max: number, minName = 16): string {
  for (const render of renders) {
    const text = toGsmAscii(render(name));
    if (text.length <= max) return text;
  }
  const short = clipWords(name, minName);
  for (const render of renders) {
    const text = toGsmAscii(render(short));
    if (text.length <= max) return text;
  }
  const last = renders[renders.length - 1] ?? ((value: string) => value);
  return fitName(last, short, max);
}

/** Hard word cap that keeps line breaks. Copy above is written under the cap; this is a guard. */
function clampWords(text: string, max: number): string {
  if (wordCount(text) <= max) return text;
  let seen = 0;
  const out: string[] = [];
  for (const line of text.split("\n")) {
    const words = line.split(/\s+/).filter(Boolean);
    if (seen + words.length <= max) {
      out.push(line);
      seen += words.length;
      continue;
    }
    const room = max - seen;
    if (room > 0) out.push(words.slice(0, room).join(" "));
    break;
  }
  return out.join("\n").trim();
}
