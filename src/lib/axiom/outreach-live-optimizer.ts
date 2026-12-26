/**
 * Live Outreach Mode + Trickle Batch Launcher + Live Interaction Feed.
 * Pure helpers only (no DB, no env) so node:test can cover them.
 */

import { createHmac, timingSafeEqual } from "node:crypto";
import { AUTOPILOT_TIME_ZONE, isInsideAutopilotHours, isWeekendLocal, nextAutopilotOpen } from "./autopilot-limits.ts";
import { isReserved555Number } from "./demand-radar.ts";
import { renderEmergencyPlumbingEmail, renderEmergencyPlumbingSms } from "./emergency-plumbing-outreach.ts";
import { finalizeOutreachBody, isMessagingOptOut } from "./legal-notices.ts";
import { isPlumbingCampaign } from "./plumber-outreach.ts";
import { isProspectHumanReply } from "./outreach-reply-classify.ts";

export const INTERACTION_EVENT_TYPES = [
  "sent",
  "delivered",
  "opened",
  "clicked_demo",
  "called_demo",
  "replied",
  "unlocked_1_dollar",
  "bounced",
  "unsubscribed",
] as const;

export type InteractionEventType = (typeof INTERACTION_EVENT_TYPES)[number];

export type InteractionChannel = "" | "sms" | "email" | "web" | "voice" | "stripe";

/** Warm-up: the trickle releases 1–20 approved cockpit leads (daily ceiling 20, see daily-cockpit.ts). */
export const TRICKLE_BATCH_MIN = 1;
export const TRICKLE_BATCH_MAX = 20;
export const DEFAULT_DAILY_TRICKLE_CAP = 35;
export const DEFAULT_TRICKLE_INTERVAL_MINUTES = 8;
export const DEFAULT_SEQUENCE_VARIANT = "a";
/** Touch 2 / Touch 3 land on the nurture drip's day-3 and day-7 steps. */
export const FOLLOW_UP_DAYS = [3, 7] as const;
export const TRICKLE_CAMPAIGN_PREFIX = "trickle_";
export const SEQUENCE_VARIANTS = ["a", "b", "c"] as const;
export type SequenceVariant = (typeof SEQUENCE_VARIANTS)[number];

export type RuntimeSettings = {
  outreachLiveMode: boolean;
  dailyTrickleCap: number;
  trickleIntervalMinutes: number;
  activeSequenceVariant: string;
  liveArmedAt: string | null;
  /** Set only by Step 3 ("LIVE TO FIRE"); cleared on every arm/disarm. */
  trickleFiredAt: string | null;
  /** Trickle picks only plumbing leads (migration 0138; on until switched off). */
  plumbingOnly: boolean;
};

export const DEFAULT_RUNTIME_SETTINGS: RuntimeSettings = {
  outreachLiveMode: false,
  dailyTrickleCap: DEFAULT_DAILY_TRICKLE_CAP,
  trickleIntervalMinutes: DEFAULT_TRICKLE_INTERVAL_MINUTES,
  activeSequenceVariant: DEFAULT_SEQUENCE_VARIANT,
  liveArmedAt: null,
  trickleFiredAt: null,
  plumbingOnly: true,
};

export function parseInteractionEventType(raw: unknown): InteractionEventType | null {
  const value = String(raw ?? "").trim().toLowerCase();
  return (INTERACTION_EVENT_TYPES as readonly string[]).includes(value) ? (value as InteractionEventType) : null;
}

export function parseSequenceVariant(raw: unknown): SequenceVariant {
  const value = String(raw ?? "").trim().toLowerCase();
  return (SEQUENCE_VARIANTS as readonly string[]).includes(value) ? (value as SequenceVariant) : "a";
}

function clampInt(raw: unknown, min: number, max: number, fallback: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

export function normalizeRuntimeSettings(row: Partial<Record<string, unknown>> | null | undefined): RuntimeSettings {
  if (!row) return { ...DEFAULT_RUNTIME_SETTINGS };
  const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v ? String(v) : null);
  return {
    outreachLiveMode: row.outreach_live_mode === true,
    dailyTrickleCap: clampInt(row.daily_trickle_cap, 0, 500, DEFAULT_DAILY_TRICKLE_CAP),
    trickleIntervalMinutes: clampInt(row.trickle_interval_minutes, 1, 240, DEFAULT_TRICKLE_INTERVAL_MINUTES),
    activeSequenceVariant: parseSequenceVariant(row.active_sequence_variant),
    liveArmedAt: iso(row.live_armed_at),
    trickleFiredAt: iso(row.trickle_fired_at),
    plumbingOnly: row.plumbing_only !== false,
  };
}

/** Env keys `/api/master/outreach/mode` verifies before arming. */
export const LIVE_MODE_REQUIRED_ENV = ["RESEND_API_KEY", "NEXT_PUBLIC_APP_URL"] as const;

export type LiveModeReadiness = {
  ready: boolean;
  missing: string[];
  /** OUTREACH_MODE must also read `live`; otherwise providers are never called. */
  envModeLive: boolean;
};

export function evaluateLiveModeReadiness(read: (key: string) => string | undefined): LiveModeReadiness {
  const missing: string[] = LIVE_MODE_REQUIRED_ENV.filter((key) => !read(key));
  const envModeLive = (read("OUTREACH_MODE") ?? "").trim().toLowerCase() === "live";
  if (!envModeLive) missing.push("OUTREACH_MODE=live");
  return { ready: missing.length === 0, missing, envModeLive };
}

/** A trickle row may only reach a provider when both keys are turned. */
export function trickleMayCallProviders(input: { envModeLive: boolean; outreachLiveMode: boolean }): boolean {
  return input.envModeLive && input.outreachLiveMode;
}

/**
 * Step 3 gate: both keys turned AND "LIVE TO FIRE" confirmed during the current arm.
 * A fire stamp older than the arm stamp (re-armed since) does not count.
 */
export function trickleMayFire(input: {
  envModeLive: boolean;
  outreachLiveMode: boolean;
  liveArmedAt: string | null;
  trickleFiredAt: string | null;
}): boolean {
  if (!trickleMayCallProviders(input)) return false;
  if (!input.liveArmedAt || !input.trickleFiredAt) return false;
  const armed = Date.parse(input.liveArmedAt);
  const fired = Date.parse(input.trickleFiredAt);
  return Number.isFinite(armed) && Number.isFinite(fired) && fired >= armed;
}

export type TrickleWindowStatus = {
  open: boolean;
  reason: "open" | "weekend" | "outside_window";
  /** Next weekday 9:00 AM PT (or now when open). */
  nextOpenAt: string;
  label: string;
};

/** Weekday 9:00 AM–4:00 PM Pacific: the same window the queue processor enforces. */
export function trickleWindowStatus(now: Date): TrickleWindowStatus {
  const open = isInsideAutopilotHours(now);
  const reason = open ? "open" : isWeekendLocal(now) ? "weekend" : "outside_window";
  const next = nextAutopilotOpen(now);
  const nextLabel = next.toLocaleString("en-US", {
    timeZone: AUTOPILOT_TIME_ZONE,
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  });
  return {
    open,
    reason,
    nextOpenAt: next.toISOString(),
    label: open
      ? "Window open · weekdays 8 AM–12 PM PT"
      : `${reason === "weekend" ? "Weekend" : "Outside 8 AM–12 PM PT"} · sends hold until ${nextLabel} PT`,
  };
}

// ---------------------------------------------------------------------------
// Step 2 → Step 3 preflight ticket (HMAC-signed, short-lived, bound to the arm)
// ---------------------------------------------------------------------------

export const TRICKLE_TICKET_TTL_MS = 10 * 60_000;

export type TrickleTicket = {
  v: 1;
  /** Expiry, epoch ms. */
  exp: number;
  size: number;
  intervalMinutes: number;
  dailyCap: number;
  /** `live_armed_at` at preflight time: re-arming invalidates the ticket. */
  armedAt: string;
};

function ticketMac(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(`trickle.v1.${payload}`).digest("base64url");
}

export function signTrickleTicket(ticket: TrickleTicket, secret: string): string {
  const payload = Buffer.from(JSON.stringify(ticket), "utf8").toString("base64url");
  return `${payload}.${ticketMac(payload, secret)}`;
}

export type TicketCheck =
  | { ok: true; ticket: TrickleTicket }
  | { ok: false; reason: "missing" | "malformed" | "bad_signature" | "expired" | "rearmed" | "settings_changed" };

export function verifyTrickleTicket(
  token: unknown,
  secret: string,
  expect: { now: Date; armedAt: string | null; intervalMinutes: number; dailyCap: number },
): TicketCheck {
  if (typeof token !== "string" || !token.trim()) return { ok: false, reason: "missing" };
  const [payload, mac, extra] = token.trim().split(".");
  if (!payload || !mac || extra !== undefined || !secret) return { ok: false, reason: "malformed" };
  const expected = Buffer.from(ticketMac(payload, secret));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return { ok: false, reason: "bad_signature" };
  let ticket: TrickleTicket;
  try {
    ticket = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as TrickleTicket;
  } catch {
    return { ok: false, reason: "malformed" };
  }
  if (ticket?.v !== 1 || !Number.isFinite(ticket.exp) || !Number.isFinite(ticket.size)) {
    return { ok: false, reason: "malformed" };
  }
  if (expect.now.getTime() > ticket.exp) return { ok: false, reason: "expired" };
  if (!expect.armedAt || ticket.armedAt !== expect.armedAt) return { ok: false, reason: "rearmed" };
  if (ticket.intervalMinutes !== expect.intervalMinutes || ticket.dailyCap !== expect.dailyCap) {
    return { ok: false, reason: "settings_changed" };
  }
  return { ok: true, ticket };
}

export function ticketFailureMessage(reason: Exclude<TicketCheck, { ok: true }>["reason"]): string {
  switch (reason) {
    case "missing":
      return "Run Step 2 (Load Trickle) before LIVE TO FIRE.";
    case "expired":
      return "Trickle preflight expired — run Load Trickle again.";
    case "rearmed":
      return "Live mode was re-armed since preflight — run Load Trickle again.";
    case "settings_changed":
      return "Cap or spacing changed since preflight — run Load Trickle again.";
    default:
      return "Trickle preflight ticket is invalid — run Load Trickle again.";
  }
}

export type TrickleCandidate = {
  leadSlug: string;
  businessName: string;
  phone: string;
  email: string;
  niche: string;
  city: string;
};

export type TrickleChannelPick = "sms" | "email" | null;

function digits(phone: string): string {
  return phone.replace(/\D/g, "");
}

export function hasRealPhone(phone: string): boolean {
  const d = digits(phone);
  return d.length >= 10 && !isReserved555Number(phone);
}

export function hasRealEmail(email: string): boolean {
  const value = email.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && !/@(example\.(com|org|net)|test\.com)$/i.test(value);
}

/**
 * Email only. Prospects never opted in to texts, so the trickle never picks SMS
 * (hard block; deliverOutreachMessage also refuses SMS without an opt-in on file).
 */
export function pickTrickleChannel(lead: Pick<TrickleCandidate, "phone" | "email">): TrickleChannelPick {
  if (hasRealEmail(lead.email)) return "email";
  return null;
}

/**
 * Leads with any 555 number are rejected outright, even if they also have an email:
 * the 555 marker means a seeded/simulated row.
 */
export function qualifiesForTrickle(lead: TrickleCandidate): boolean {
  if (!lead.leadSlug.trim() || !lead.businessName.trim()) return false;
  if (lead.phone.trim() && isReserved555Number(lead.phone)) return false;
  return pickTrickleChannel(lead) !== null;
}

/** Batch size: requested value clamped to 1–20, then capped by what is left of today's trickle cap. */
export function resolveTrickleBatchSize(input: {
  requested?: number;
  dailyCap: number;
  sentOrQueuedToday: number;
}): number {
  const requested = clampInt(input.requested ?? TRICKLE_BATCH_MIN, TRICKLE_BATCH_MIN, TRICKLE_BATCH_MAX, TRICKLE_BATCH_MIN);
  const room = Math.max(0, Math.floor(input.dailyCap) - Math.max(0, Math.floor(input.sentOrQueuedToday)));
  return Math.min(requested, room);
}

export type TrickleSlot<T> = { item: T; touch1At: string; followUps: { step: number; at: string }[] };

/** Touch 1 for item i fires at start + i·interval; Touch 2/3 at +3d / +7d from that. */
export function planTrickleSchedule<T>(items: T[], start: Date, intervalMinutes: number): TrickleSlot<T>[] {
  const gap = Math.max(1, Math.floor(intervalMinutes)) * 60_000;
  return items.map((item, index) => {
    const t1 = start.getTime() + index * gap;
    return {
      item,
      touch1At: new Date(t1).toISOString(),
      followUps: FOLLOW_UP_DAYS.map((day) => ({ step: day, at: new Date(t1 + day * 86_400_000).toISOString() })),
    };
  });
}

export function trickleDemoUrl(origin: string, lead: { leadSlug: string }, variant: string): string {
  const base = origin.trim().replace(/\/$/, "");
  const url = new URL(`/t/${encodeURIComponent(lead.leadSlug)}`, `${base}/`);
  url.searchParams.set("lead", lead.leadSlug);
  url.searchParams.set("src", "trickle");
  url.searchParams.set("v", variant);
  return url.toString();
}

/** Tag an existing preview link so `/t/[slug]` and the feed can attribute the visit. */
export function withTrickleTracking(link: string, variant: string): string {
  try {
    const url = new URL(link);
    url.searchParams.set("src", "trickle");
    url.searchParams.set("v", variant);
    return url.toString();
  } catch {
    return link;
  }
}

export type TouchCopy = { subject: string; body: string };

const TOUCH_COPY: Record<SequenceVariant, Record<1 | 2 | 3, (b: string, url: string) => TouchCopy>> = {
  a: {
    1: (b, url) => ({
      subject: `${b}: your booking page is live`,
      body: `Hi ${b} — we built you a 24/7 booking page that answers missed calls. See it: ${url}`,
    }),
    2: (b, url) => ({
      subject: `${b}: did you see your demo?`,
      body: `Quick follow-up for ${b}: your demo page is still reserved. $1 unlocks it for 14 days: ${url}`,
    }),
    3: (b, url) => ({
      subject: `${b}: last call on your page`,
      body: `Last note for ${b} — we'll release your demo page soon. Take a look before it goes: ${url}`,
    }),
  },
  b: {
    1: (b, url) => ({
      subject: `Missed calls at ${b}?`,
      body: `${b}: every missed call is a lost job. Your page books them while you work: ${url}`,
    }),
    2: (b, url) => ({
      subject: `${b}: try the instant-quote demo`,
      body: `${b}, tap the HELP button on your demo to hear how customers get booked: ${url}`,
    }),
    3: (b, url) => ({
      subject: `${b}: $1 for 14 days`,
      body: `${b}: $1 unlocks your page for 14 days, then only if it lands you a real lead: ${url}`,
    }),
  },
  c: {
    1: (b, url) => ({
      subject: `${b} — preview ready`,
      body: `${b}, your storefront preview is ready to view: ${url}`,
    }),
    2: (b, url) => ({
      subject: `${b} — still holding your preview`,
      body: `Still holding the ${b} preview for you: ${url}`,
    }),
    3: (b, url) => ({
      subject: `${b} — closing your preview`,
      body: `Closing the ${b} preview this week. One last look: ${url}`,
    }),
  },
};

/** Final copy includes the STOP / unsubscribe notice. */
export function renderTouch(
  variant: string,
  touch: 1 | 2 | 3,
  channel: "sms" | "email",
  lead: { businessName: string; firstName?: string; leadId?: string; niche?: string },
  url: string,
): TouchCopy {
  const niche = lead.niche ?? "plumbing";
  if (isPlumbingCampaign(niche)) {
    const leadId = (lead.leadId ?? lead.businessName).trim();
    if (channel === "sms" && touch === 1) {
      const body = renderEmergencyPlumbingSms({
        businessName: lead.businessName,
        firstName: lead.firstName,
        previewUrl: url,
        leadId,
      });
      return { subject: "", body: finalizeOutreachBody(body, channel) };
    }
    const mail = renderEmergencyPlumbingEmail(touch, {
      businessName: lead.businessName,
      firstName: lead.firstName,
      previewUrl: url,
      leadId,
    });
    return { subject: mail.subject, body: finalizeOutreachBody(mail.text, channel) };
  }
  const v = parseSequenceVariant(variant);
  const copy = TOUCH_COPY[v][touch](lead.businessName.trim().slice(0, 80), url);
  return { subject: copy.subject, body: finalizeOutreachBody(copy.body, channel) };
}

export function touchForStep(step: number): 1 | 2 | 3 {
  if (step >= 7) return 3;
  if (step >= 3) return 2;
  return 1;
}

/** Provider telemetry (Resend / Twilio status) → feed event. `null` = not interesting. */
export function interactionFromTelemetry(eventType: string): InteractionEventType | null {
  const t = eventType.trim().toLowerCase();
  if (t === "delivered") return "delivered";
  if (t === "opened" || t === "open") return "opened";
  if (t === "clicked" || t === "click") return "clicked_demo";
  if (t === "bounced" || t === "bounce" || t === "undelivered" || t === "failed") return "bounced";
  if (t === "complained" || t === "complaint" || t === "unsubscribed") return "unsubscribed";
  return null;
}

/** Inbound SMS: STOP → unsubscribed; human text → replied; autoresponders → null (no feed noise). */
export function interactionFromInboundSms(body: string): InteractionEventType | null {
  if (isMessagingOptOut(body)) return "unsubscribed";
  return isProspectHumanReply(body) ? "replied" : null;
}

/** Funnel beacons that double as feed events. */
export function interactionFromFunnelEvent(event: string): InteractionEventType | null {
  if (event === "clicked") return "clicked_demo";
  if (event === "help_sim_used") return "called_demo";
  return null;
}

export function snippet(text: string, max = 140): string {
  const flat = String(text ?? "").replace(/\s+/g, " ").trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 1)}…`;
}

export function last10Digits(phone: string): string {
  const d = digits(phone);
  return d.length >= 10 ? d.slice(-10) : "";
}

/**
 * Progress of the trickle run released by the current Step 3 stamp, derived from the
 * queue on every poll so a `/master` reload mid-drip keeps the bar.
 */
export type TrickleRunProgress = {
  firedAt: string;
  /** Touch 1 rows this run covers: still queued + released since the fire stamp. */
  total: number;
  released: number;
  pct: number;
  done: boolean;
};

export type TrickleQueueStatus = {
  pending: number;
  sentToday: number;
  failedToday: number;
  nextAt: string | null;
  lastSentAt: string | null;
  /** Null when no fire stamp is active (simulation, armed-not-fired, or pre-0122). */
  run: TrickleRunProgress | null;
};

/**
 * `releasedSinceFire` counts trickle Touch 1 rows that left the queue (sent or failed)
 * at or after `firedAt`; `pending` is what is still queued. Rows queued in the fire
 * transaction share its `now()`, so the run total needs no extra column.
 */
export function trickleRunProgress(input: {
  firedAt: string | null;
  pending: number;
  releasedSinceFire: number;
}): TrickleRunProgress | null {
  if (!input.firedAt || !Number.isFinite(Date.parse(input.firedAt))) return null;
  const pending = Math.max(0, Math.floor(Number(input.pending) || 0));
  const released = Math.max(0, Math.floor(Number(input.releasedSinceFire) || 0));
  const total = pending + released;
  return {
    firedAt: input.firedAt,
    total,
    released,
    pct: total > 0 ? Math.round((released / total) * 100) : 100,
    done: pending === 0,
  };
}

/** Whole seconds until `nextAt`, floored at 0; null when nothing is queued. */
export function secondsUntil(nextAt: string | null, now: Date): number | null {
  if (!nextAt) return null;
  const ms = Date.parse(nextAt);
  if (!Number.isFinite(ms)) return null;
  return Math.max(0, Math.ceil((ms - now.getTime()) / 1000));
}
