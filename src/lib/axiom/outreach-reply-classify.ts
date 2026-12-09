/**
 * Separates human prospect replies from autoresponders / delivery noise so drips halt only on real engagement.
 */

const AUTO_REPLY_PATTERNS: RegExp[] = [
  /out\s+of\s+office/i,
  /automatic\s+reply/i,
  /auto[-\s]?reply/i,
  /vacation\s+(reply|responder|notice)/i,
  /mailer-daemon/i,
  /postmaster@/i,
  /delivery\s+status\s+notification/i,
  /undeliverable/i,
  /message\s+not\s+delivered/i,
  /no longer (at|with) this (company|organization)/i,
  /do not reply to this (message|email)/i,
];

export function isProspectAutoReply(body: string | null | undefined): boolean {
  const text = String(body ?? "").replace(/\s+/g, " ").trim();
  if (!text) return false;
  return AUTO_REPLY_PATTERNS.some((re) => re.test(text));
}

/** True when the inbound body is worth treating as a human reply (not OOO / daemon noise). */
export function isProspectHumanReply(body: string | null | undefined): boolean {
  const text = String(body ?? "").trim();
  if (!text) return false;
  return !isProspectAutoReply(text);
}