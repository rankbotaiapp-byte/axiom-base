/**
 * Master watchdog — pure diagnosis and remediation rules.
 * Persistence and provider I/O live in master-watchdog.server.ts.
 */

import { masterLoopForNiche } from "../../config/AutopilotContentEngine.ts";
import { isAnimalMediaUrl, resolveDemoLoop } from "./branded-demo-loop.ts";
import { TWILIO_CARRIER_FILTER_CODE } from "./self-correction.ts";
import { isExpiredOAuthError } from "./social-publish.ts";

export const WATCHDOG_SUBSYSTEMS = [
  "social_oauth",
  "twilio",
  "storefront",
  "stripe",
  "treasury",
] as const;
export type WatchdogSubsystem = (typeof WATCHDOG_SUBSYSTEMS)[number];

export const WATCHDOG_SEVERITIES = ["info", "warning", "critical"] as const;
export type WatchdogSeverity = (typeof WATCHDOG_SEVERITIES)[number];

export const WATCHDOG_STATUSES = ["open", "auto_resolved", "pending_owner", "escalated"] as const;
export type WatchdogStatus = (typeof WATCHDOG_STATUSES)[number];

export const MAX_SOCIAL_POST_RETRIES = 3;
export const TWILIO_A2P_FILTER_CODE = "30034";
export const TWILIO_CARRIER_CODES = [TWILIO_CARRIER_FILTER_CODE, TWILIO_A2P_FILTER_CODE] as const;
export const STALLED_QUEUE_MINUTES = 120;
export const CONVERSION_STALL_DAYS = 14;
export const PLATFORM_CREDIT_FLOOR = 10;
export const TREASURY_HEADROOM_FLOOR_CENTS = 250;
export const SOCIAL_TOKEN_REFRESH_SKEW_MS = 24 * 60 * 60 * 1000;

export type WatchdogIncidentDraft = {
  shopId: string | null;
  subsystem: WatchdogSubsystem;
  severity: WatchdogSeverity;
  diagnosisCode: string;
  summary: string;
  remediationTier: 1 | 2 | 3;
  actionTaken: string;
  status: WatchdogStatus;
  ownerMagicToken?: string | null;
  metadata?: Record<string, unknown>;
};

export type WatchdogDeskBuckets = {
  autoResolved: WatchdogIncidentDraft[];
  pendingOwner: WatchdogIncidentDraft[];
  escalations: WatchdogIncidentDraft[];
};

export function isWatchdogSubsystem(value: string): value is WatchdogSubsystem {
  return (WATCHDOG_SUBSYSTEMS as readonly string[]).includes(value);
}

export function isTwilioCarrierWatchdogCode(errorCode: string): boolean {
  const code = String(errorCode || "").trim();
  return (TWILIO_CARRIER_CODES as readonly string[]).includes(code);
}

export function isRevokedOAuthError(message: string): boolean {
  return /revoked|invalid_grant|error.?code.?190|#190\b|user.?denied|session has been invalidated|needs_reauth|OAuthException/i.test(
    message,
  );
}

export function isTransientPublishError(message: string): boolean {
  if (isRevokedOAuthError(message) && !/\b(429|502|503|504|timeout)\b/i.test(message)) return false;
  return /timeout|ETIMEDOUT|ECONNRESET|EAI_AGAIN|429|502|503|504|temporarily|rate.?limit|try again|unavailable/i.test(
    message,
  );
}

export function publishRetryCount(lastError: string): number {
  const match = /retry:(\d+)/i.exec(lastError);
  if (!match) return 0;
  const n = Number(match[1]);
  return Number.isFinite(n) ? n : 0;
}

export function canRetryFailedSocialPost(lastError: string): boolean {
  if (!lastError.trim()) return false;
  if (publishRetryCount(lastError) >= MAX_SOCIAL_POST_RETRIES) return false;
  if (isRevokedOAuthError(lastError) && !isTransientPublishError(lastError)) return false;
  return isTransientPublishError(lastError);
}

export function nextPublishRetryStamp(lastError: string): string {
  const next = Math.min(MAX_SOCIAL_POST_RETRIES, publishRetryCount(lastError) + 1);
  const rest = lastError.replace(/\s*\[retry:\d+\]\s*/gi, " ").trim();
  return `${rest} [retry:${next}]`.trim();
}

export function classifyHeroMedia(input: {
  heroVideoUrl?: string | null;
  heroImageUrl?: string | null;
  heroMediaUrl?: string | null;
  niche: string;
}): { broken: boolean; reason: string; fallbackUrl: string } {
  const url = String(input.heroVideoUrl || input.heroMediaUrl || input.heroImageUrl || "").trim();
  const fallbackUrl = resolveDemoLoop(input.niche) || masterLoopForNiche(input.niche);
  if (!url) return { broken: true, reason: "missing_hero", fallbackUrl };
  if (/\.\.|javascript:/i.test(url)) return { broken: true, reason: "unsafe_hero", fallbackUrl };
  if (isAnimalMediaUrl(url)) return { broken: true, reason: "wildlife_hero", fallbackUrl };
  if (/barber-hero\.jpg/i.test(url) && !/barber|salon/i.test(input.niche)) {
    return { broken: true, reason: "placeholder_hero", fallbackUrl };
  }
  return { broken: false, reason: "", fallbackUrl };
}

export function classifyBilling(input: {
  status?: string | null;
  stripeConnectStatus?: string | null;
  stripeChargesEnabled?: boolean | null;
  stripeAccountId?: string | null;
}): { diagnosis: "past_due" | "connect_incomplete" | null; summary: string } {
  const status = String(input.status || "").toLowerCase();
  if (status === "past_due" || status === "unpaid" || status === "incomplete_expired") {
    return { diagnosis: "past_due", summary: "Subscription is past due — owner billing magic link" };
  }
  const connect = String(input.stripeConnectStatus || "").toLowerCase();
  const account = String(input.stripeAccountId || "").trim();
  const charges = input.stripeChargesEnabled === true;
  if (!charges && (connect === "none" || connect === "pending" || connect === "" || !account)) {
    return { diagnosis: "connect_incomplete", summary: "Stripe Connect onboarding is incomplete" };
  }
  return { diagnosis: null, summary: "" };
}

export function classifyTreasury(input: {
  pause?: boolean;
  reason?: string;
  totalSpendCents?: number;
  totalDailyCapCents?: number;
  platformCreditBalance?: number;
}): { alert: boolean; diagnosis: string; summary: string } {
  const cap = Number(input.totalDailyCapCents || 0);
  const spend = Number(input.totalSpendCents || 0);
  const headroom = cap > 0 ? cap - spend : Number.POSITIVE_INFINITY;
  if (input.pause) {
    return {
      alert: true,
      diagnosis: "treasury_paused",
      summary: input.reason || "Platform treasury paused — escalate to /master",
    };
  }
  if (Number(input.platformCreditBalance ?? PLATFORM_CREDIT_FLOOR) < PLATFORM_CREDIT_FLOOR) {
    return {
      alert: true,
      diagnosis: "credits_low",
      summary: `Platform AI credits below floor (${PLATFORM_CREDIT_FLOOR})`,
    };
  }
  if (Number.isFinite(headroom) && headroom < TREASURY_HEADROOM_FLOOR_CENTS) {
    return {
      alert: true,
      diagnosis: "treasury_headroom",
      summary: "Treasury headroom is below the safe daily threshold",
    };
  }
  return { alert: false, diagnosis: "", summary: "" };
}

export function classifyConversionStall(input: {
  shopAgeDays: number;
  bookingsLastWindow: number;
  windowDays?: number;
}): boolean {
  const windowDays = input.windowDays ?? CONVERSION_STALL_DAYS;
  return input.shopAgeDays >= windowDays && input.bookingsLastWindow <= 0;
}

export function socialTokenDue(expiresAt: string | Date | null | undefined, now = Date.now()): boolean {
  if (!expiresAt) return true;
  const when = expiresAt instanceof Date ? expiresAt.getTime() : Date.parse(String(expiresAt));
  if (!Number.isFinite(when)) return true;
  return when - now <= SOCIAL_TOKEN_REFRESH_SKEW_MS;
}

export function ownerReconnectSms(input: { shopName: string; reconnectUrl: string }): string {
  return `AXIOM: ${input.shopName} social/GBP access was revoked. 1-tap reconnect: ${input.reconnectUrl}`;
}

export function ownerBillingSms(input: { shopName: string; billingUrl: string; kind: "past_due" | "connect_incomplete" }): string {
  if (input.kind === "past_due") {
    return `AXIOM: ${input.shopName} billing is past due. Update payment: ${input.billingUrl}`;
  }
  return `AXIOM: ${input.shopName} still needs Stripe payouts. Finish Connect: ${input.billingUrl}`;
}

export function bucketWatchdogIncidents(rows: WatchdogIncidentDraft[]): WatchdogDeskBuckets {
  return {
    autoResolved: rows.filter((row) => row.status === "auto_resolved" || (row.remediationTier === 1 && row.status !== "escalated")),
    pendingOwner: rows.filter((row) => row.status === "pending_owner" || row.remediationTier === 2),
    escalations: rows.filter((row) => row.status === "escalated" || row.remediationTier === 3),
  };
}

export function incidentFingerprint(input: {
  shopId: string | null;
  subsystem: WatchdogSubsystem;
  diagnosisCode: string;
}): string {
  return `${input.shopId || "platform"}:${input.subsystem}:${input.diagnosisCode}`;
}

export function expiredOAuthNeedsReconnect(message: string): boolean {
  return isRevokedOAuthError(message) || isExpiredOAuthError(message);
}
