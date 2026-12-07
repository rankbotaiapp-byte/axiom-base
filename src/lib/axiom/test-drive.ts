import { toE164 } from "./notify-target";

export const TEST_DRIVE_MESSAGE_KIND = "owner_test_drive" as const;

export const TEST_DRIVE_RATE_PER_PHONE_HOUR = 3;
export const TEST_DRIVE_RATE_PER_SLUG_DAY = 10;

export type TestDriveStatus = "sent" | "booked" | "expired";

export function normalizeTestDrivePhone(raw: string): string {
  return toE164(raw.trim()) || raw.trim();
}

export function isTestDriveBookReply(body: string): boolean {
  const trimmed = body.trim();
  return /^[12]\b/.test(trimmed) || trimmed === "1" || trimmed === "2";
}

export function nicheEmergencyTestSms(input: { businessName: string; niche?: string }): string {
  const name = input.businessName.trim() || "Your shop";
  const niche = (input.niche || "trades").toLowerCase();
  if (niche.includes("plumb")) {
    return `${name}: EMERGENCY — basement backup reported at 742 Oak St. Water rising. Reply 1 to ACCEPT dispatch test slot or 2 for afternoon. (Axiom test-drive — not a billable lead.)`;
  }
  if (niche.includes("hvac")) {
    return `${name}: EMERGENCY — no heat call at 742 Oak St. Elderly resident. Reply 1 to ACCEPT test dispatch or 2 for queue. (Axiom test-drive.)`;
  }
  if (niche.includes("electric")) {
    return `${name}: EMERGENCY — partial outage, buzzing panel at 742 Oak St. Reply 1 to ACCEPT test dispatch or 2 for callback. (Axiom test-drive.)`;
  }
  return `${name}: EMERGENCY service request near you — "Active leak / no service". Reply 1 to ACCEPT test dispatch or 2 for afternoon window. (Axiom test-drive — simulated.)`;
}

export function testDriveBookedReceipt(input: { businessName: string }): string {
  return `BOOKED (TEST-DRIVE) for ${input.businessName.trim() || "your shop"}. This was a simulated emergency text — no real homeowner was charged and billing was not changed. Reply STOP to opt out.`;
}

export type ForwardingCarrier = "att_tmobile" | "verizon";

export function conditionalForwardingCodes(e164: string): {
  attTmobileEnable: string;
  attTmobileDisable: string;
  verizonEnable: string;
  verizonDisable: string;
} {
  const digits = e164.replace(/\D/g, "");
  const national = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  return {
    attTmobileEnable: `*61*${national}#`,
    attTmobileDisable: "##61#",
    verizonEnable: `*71${national}`,
    verizonDisable: "*73",
  };
}

export function rateLimitKeyPhoneHour(phone: string, hourBucket: string): string {
  return `td:ph:${phone}:${hourBucket}`;
}

export function rateLimitKeySlugDay(slug: string, dayBucket: string): string {
  return `td:slug:${slug}:${dayBucket}`;
}

export function testDriveRateAllowed(phoneSendsThisHour: number, slugSendsToday: number): { ok: boolean; reason?: string } {
  if (phoneSendsThisHour >= TEST_DRIVE_RATE_PER_PHONE_HOUR) {
    return { ok: false, reason: "rate_limit_phone" };
  }
  if (slugSendsToday >= TEST_DRIVE_RATE_PER_SLUG_DAY) {
    return { ok: false, reason: "rate_limit_slug" };
  }
  return { ok: true };
}