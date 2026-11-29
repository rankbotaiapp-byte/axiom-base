/**
 * Live Outreach Mode + Trickle Batch Launcher + Live Interaction Feed.
 * Pure helpers only (no DB, no env) so node:test can cover them.
 */

import { isReserved555Number } from "./demand-radar.ts";
import { finalizeOutreachBody, isMessagingOptOut } from "./legal-notices.ts";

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

export const TRICKLE_BATCH_MIN = 25;
export const TRICKLE_BATCH_MAX = 50;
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
};

export const DEFAULT_RUNTIME_SETTINGS: RuntimeSettings = {
  outreachLiveMode: false,
  dailyTrickleCap: DEFAULT_DAILY_TRICKLE_CAP,
  trickleIntervalMinutes: DEFAULT_TRICKLE_INTERVAL_MINUTES,
  activeSequenceVariant: DEFAULT_SEQUENCE_VARIANT,
  liveArmedAt: null,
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
  const armed = row.live_armed_at;
  return {
    outreachLiveMode: row.outreach_live_mode === true,
    dailyTrickleCap: clampInt(row.daily_trickle_cap, 0, 500, DEFAULT_DAILY_TRICKLE_CAP),
    trickleIntervalMinutes: clampInt(row.trickle_interval_minutes, 1, 240, DEFAULT_TRICKLE_INTERVAL_MINUTES),
    activeSequenceVariant: parseSequenceVariant(row.active_sequence_variant),
    liveArmedAt: armed instanceof Date ? armed.toISOString() : armed ? String(armed) : null,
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

/** SMS when there is a real non-555 phone, else email, else not qualified. */
export function pickTrickleChannel(lead: Pick<TrickleCandidate, "phone" | "email">): TrickleChannelPick {
  if (hasRealPhone(lead.phone)) return "sms";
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

/** Batch size: requested value clamped to 25–50, then capped by what is left of today's trickle cap. */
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
  lead: { businessName: string },
  url: string,
): TouchCopy {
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

/** Inbound SMS from a prospect: STOP → unsubscribed, anything else → replied. */
export function interactionFromInboundSms(body: string): InteractionEventType {
  return isMessagingOptOut(body) ? "unsubscribed" : "replied";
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

export type TrickleQueueStatus = {
  pending: number;
  sentToday: number;
  failedToday: number;
  nextAt: string | null;
  lastSentAt: string | null;
};

/** Whole seconds until `nextAt`, floored at 0; null when nothing is queued. */
export function secondsUntil(nextAt: string | null, now: Date): number | null {
  if (!nextAt) return null;
  const ms = Date.parse(nextAt);
  if (!Number.isFinite(ms)) return null;
  return Math.max(0, Math.ceil((ms - now.getTime()) / 1000));
}
