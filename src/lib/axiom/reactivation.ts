/**
 * Past-customer 180-day reactivation: pure gating rules.
 * DB + Twilio I/O lives in reactivation.server.ts.
 */

import { REACTIVATION_MIN_DAYS, buildTenantReactivationSms, daysSinceJob } from "./conversion-copy.ts";
import { isReserved555Number } from "./demand-radar.ts";
import { evaluateOutboundGate, PLATFORM_TIME_ZONE } from "./platform-guards.ts";

export const REACTIVATION_KIND = "reactivation_180d";
export const REACTIVATION_SWEEP_LIMIT = 25;

export type ReactivationCandidate = {
  shopId: string;
  shopName: string;
  niche?: string | null;
  ownerName?: string | null;
  customerName: string;
  customerPhone: string;
  lastJobAt: string;
  lastService?: string | null;
  optedOut?: boolean;
  isSimulated?: boolean;
};

export type ReactivationSkip = "quiet_hours" | "opt_out" | "too_recent" | "no_phone" | "reserved_555" | "simulated";

export type ReactivationDecision =
  | { send: true; body: string }
  | { send: false; reason: ReactivationSkip };

/**
 * One gate for every reactivation text: STOP/suppression first, then simulated rows,
 * reserved 555 numbers, the 180-day floor, and finally the 08:00-20:00 local send window.
 */
export function evaluateReactivation(
  candidate: ReactivationCandidate,
  now: Date = new Date(),
  timeZone: string = PLATFORM_TIME_ZONE,
): ReactivationDecision {
  const phone = candidate.customerPhone.trim();
  if (!phone || phone.replace(/\D/g, "").length < 10) return { send: false, reason: "no_phone" };
  const gate = evaluateOutboundGate({
    now,
    timeZone,
    optedOut: candidate.optedOut === true,
    isSimulated: candidate.isSimulated === true,
  });
  if (!gate.allow && gate.reason === "opt_out") return { send: false, reason: "opt_out" };
  if (!gate.allow && gate.reason === "simulated_blocked") return { send: false, reason: "simulated" };
  if (isReserved555Number(phone)) return { send: false, reason: "reserved_555" };
  if (daysSinceJob(candidate.lastJobAt, now) < REACTIVATION_MIN_DAYS) return { send: false, reason: "too_recent" };
  if (!gate.allow) return { send: false, reason: "quiet_hours" };
  return {
    send: true,
    body: buildTenantReactivationSms({
      customerFirst: candidate.customerName,
      ownerName: candidate.ownerName,
      tenantName: candidate.shopName,
      lastService: candidate.lastService,
      niche: candidate.niche,
    }),
  };
}
