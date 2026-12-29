/**
 * Morning outreach lane picker (pure — safe for tests and client bundles).
 */

import { isValidLeadEmail } from "./daily-cockpit";
import { parsePhoneLine, type PhoneLine } from "./funnel";

export type OutreachRouteChannel = "email" | "sms" | "skip";

export type LeadOutreachRoutingInput = {
  email?: string | null;
  phone?: string | null;
  phoneLine?: string | null;
  lineType?: string | null;
  smsOptIn?: boolean | null;
  optedOut?: boolean | null;
  alreadyContacted?: boolean | null;
  quarantined?: boolean | null;
};

function resolvePhoneLine(phoneLine?: string | null, lineType?: string | null): PhoneLine {
  const typed = String(lineType ?? "").trim().toLowerCase();
  if (typed === "mobile" || typed === "nonfixedvoip" || typed === "non-fixed voip") return "mobile";
  if (typed === "landline" || typed === "fixedvoip" || typed === "fixed voip") return "landline";
  try {
    return parsePhoneLine(phoneLine);
  } catch {
    return "";
  }
}

function digitsOnly(phone: string): string {
  return phone.replace(/\D/g, "");
}

/** North American toll-free / shared-cost prefixes (protect A2P 10DLC: cold SMS avoided). */
export function isTollFreeOrSpecialPhone(phone: string | null | undefined): boolean {
  const d = digitsOnly(String(phone ?? ""));
  const core = d.length === 11 && d.startsWith("1") ? d.slice(1) : d;
  if (core.length < 10) return false;
  const area = core.slice(0, 3);
  return /^(800|888|877|866|855|844|833|822)$/.test(area);
}

function hasUsablePhone(phone: string | null | undefined): boolean {
  return digitsOnly(String(phone ?? "")).length >= 10;
}

export type ClassifiedLeadChannel = {
  channel: OutreachRouteChannel;
  reason: string;
};

export function classifyLeadOutreachChannel(lead: LeadOutreachRoutingInput): ClassifiedLeadChannel {
  const email = String(lead.email ?? "").trim();
  const phone = String(lead.phone ?? "").trim();
  const validEmail = isValidLeadEmail(email);
  const phoneLine = resolvePhoneLine(lead.phoneLine, lead.lineType);
  const mobile = phoneLine === "mobile" && hasUsablePhone(phone);
  const smsOptIn = lead.smsOptIn === true;

  if (lead.optedOut) return { channel: "skip", reason: "opted_out" };
  if (lead.alreadyContacted) return { channel: "skip", reason: "already_contacted" };
  if (lead.quarantined) return { channel: "skip", reason: "quarantined" };
  if (!validEmail && !hasUsablePhone(phone)) return { channel: "skip", reason: "no_contact_channel" };

  if (smsOptIn && mobile) {
    return { channel: "sms", reason: "sms_opt_in" };
  }

  if (validEmail) {
    if (mobile && !smsOptIn) {
      return { channel: "email", reason: "email_default_both_channels" };
    }
    if (phoneLine === "landline" || isTollFreeOrSpecialPhone(phone)) {
      return { channel: "email", reason: "email_protect_sms_line" };
    }
    return { channel: "email", reason: "valid_email" };
  }

  if (mobile) {
    return { channel: "sms", reason: "mobile_no_email" };
  }

  return { channel: "skip", reason: "no_routable_channel" };
}