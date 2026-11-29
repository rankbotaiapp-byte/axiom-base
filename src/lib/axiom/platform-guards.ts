/** Shared platform guards: quiet hours, opt-out, $25 voice cap, live vs simulated. */

import { DEFAULT_VOICE_DAILY_CAP_CENTS, voiceSpendExceeded } from "./voice-receptionist.ts";
import { isMessagingOptOut } from "./legal-notices.ts";

export const PLATFORM_TIME_ZONE = "America/Los_Angeles";
/** Inclusive 08:00 local. */
export const PLATFORM_SEND_WINDOW_START_MIN = 8 * 60;
/** Inclusive 20:00 local. */
export const PLATFORM_SEND_WINDOW_END_MIN = 20 * 60;
export const AI_VOICE_DAILY_CAP_CENTS = DEFAULT_VOICE_DAILY_CAP_CENTS;

/** SQL fragment: live money/ROI/treasury never counts simulated rows. */
export const LIVE_NOT_SIMULATED_SQL = "coalesce(is_simulated, false) = false";

export function liveNotSimulatedClause(alias = ""): string {
  const col = alias ? `${alias}.is_simulated` : "is_simulated";
  return `coalesce(${col}, false) = false`;
}

export function zonedMinutesOf(now: Date, timeZone = PLATFORM_TIME_ZONE): number {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const bag: Record<string, string> = {};
  for (const part of fmt.formatToParts(now)) bag[part.type] = part.value;
  let hour = Number(bag.hour);
  if (hour === 24) hour = 0;
  return hour * 60 + Number(bag.minute);
}

export function isInsidePlatformSendWindow(now = new Date(), timeZone = PLATFORM_TIME_ZONE): boolean {
  const minutes = zonedMinutesOf(now, timeZone);
  return minutes >= PLATFORM_SEND_WINDOW_START_MIN && minutes <= PLATFORM_SEND_WINDOW_END_MIN;
}

export type OutboundGateReason =
  | "ok"
  | "quiet_hours"
  | "opt_out"
  | "voice_cap"
  | "simulated_blocked";

export type OutboundGate = {
  allow: boolean;
  reason: OutboundGateReason;
};

export function evaluateOutboundGate(input: {
  now?: Date;
  timeZone?: string;
  optedOut?: boolean;
  body?: string;
  voiceSpentCents?: number;
  voiceCapCents?: number;
  isSimulated?: boolean;
  allowSimulated?: boolean;
}): OutboundGate {
  if (input.optedOut || (input.body && isMessagingOptOut(input.body))) {
    return { allow: false, reason: "opt_out" };
  }
  if (input.isSimulated && input.allowSimulated !== true) {
    return { allow: false, reason: "simulated_blocked" };
  }
  if (
    typeof input.voiceSpentCents === "number" &&
    voiceSpendExceeded(input.voiceSpentCents, input.voiceCapCents ?? AI_VOICE_DAILY_CAP_CENTS)
  ) {
    return { allow: false, reason: "voice_cap" };
  }
  if (!isInsidePlatformSendWindow(input.now ?? new Date(), input.timeZone ?? PLATFORM_TIME_ZONE)) {
    return { allow: false, reason: "quiet_hours" };
  }
  return { allow: true, reason: "ok" };
}

export function shouldCountLiveRevenue(isSimulated: boolean | null | undefined): boolean {
  return isSimulated !== true;
}

export function newTestRunId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `run_${Date.now().toString(36)}_${rand}`;
}
