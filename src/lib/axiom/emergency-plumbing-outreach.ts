/**
 * Emergency Plumbing cold outreach: 3 plain-text emails + SMS touch.
 * Deterministic spintax per lead id so no two sends are byte-identical.
 */
import { SMS_SEGMENT_CHARS, toGsmAscii, wordCount } from "./conversion-copy.ts";
import {
  businessNameOnFile,
  outreachBusinessDisplay,
  scrubUnresolvedOutreachPlaceholders,
} from "./outreach-addressing.ts";

function companyLabel(value: string): string {
  const clean = toGsmAscii(value).replace(/\s+/g, " ").trim();
  const head = clean.split(/\s+[-|:]\s+|\s*[|,(]\s*/)[0] || clean;
  const short = head.replace(/\s+(llc|l\.l\.c\.|inc\.?|co\.?|corp\.?|ltd\.?)$/i, "").trim() || head;
  if (short.length <= 40) return short;
  const cut = short.slice(0, 41);
  const space = cut.lastIndexOf(" ");
  return (space > 3 ? cut.slice(0, space) : short.slice(0, 40)).trim();
}

export type EmergencyPlumbingTokens = {
  firstName: string;
  companyName: string;
  previewUrl: string;
};

export type EmergencyPlumbingTouch = 1 | 2 | 3;

const EMAIL2_BODY = (
  t: EmergencyPlumbingTokens,
) => `Hey ${t.companyName} team,

Here is the live preview for ${t.companyName}:
${t.previewUrl}

Unlock it for $1 for 14 days — or until it books your first real job. Then $150/mo flat or $1,500 once to own it.

— Eric`;

const EMAIL3_BODY = (t: EmergencyPlumbingTokens) => `Hey ${t.companyName} team,

I'm releasing the ${t.companyName} preview in 48 hours. Last chance to look:
${t.previewUrl}

— Eric`;

const TEMPLATES = {
  email1: {
    subject: "{{company_name}} website",
    body: `Hey {{company_name}} team,

{I went ahead and built|I already built|I put together} a custom website for {{company_name}} that {answers missed calls|picks up missed calls|catches missed calls}, {texts leads back in seconds|texts new leads back fast|replies to leads in seconds}, and books emergency plumbing jobs 24/7 while you're on a truck.

Your business name and phone number are already loaded on it. Want me to send the link over?`,
  },
  sms: `Hey {{first_name}}, Eric here — I {built|made} a 24/7 booking site for {{company_name}} so after-hours {burst pipes|pipe calls|late calls} skip voicemail. 15-sec look: {{preview_url}}`,
  email2: {
    subject: "re: {{company_name}} website",
    body: EMAIL2_BODY,
  },
  email3: {
    subject: "closing {{company_name}} preview",
    body: EMAIL3_BODY,
  },
} as const;

function hashSeed(leadId: string): number {
  let hash = 2166136261;
  const key = `ep.${leadId}`;
  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** Pick one branch per `{a|b|c}` group; same leadId always picks the same branch. */
export function applyDeterministicSpintax(template: string, leadId: string): string {
  let seed = hashSeed(leadId || "lead");
  return template.replace(/\{([^{}|]+(?:\|[^{}|]+)+)\}/g, (_match, group: string) => {
    const options = group.split("|").map((s) => s.trim()).filter(Boolean);
    if (options.length === 0) return "";
    const idx = seed % options.length;
    seed = Math.floor(seed / options.length) + 1;
    return options[idx] ?? options[0]!;
  });
}

function fillPlaceholders(template: string, tokens: EmergencyPlumbingTokens): string {
  return scrubUnresolvedOutreachPlaceholders(
    template
      .replaceAll("{{first_name}}", tokens.firstName)
      .replaceAll("{{company_name}}", tokens.companyName)
      .replaceAll("{{preview_url}}", tokens.previewUrl),
  );
}

function clipFirstName(value: string | null | undefined, business: string): string {
  const raw = toGsmAscii(String(value ?? "")).trim();
  if (raw) return raw.split(/\s+/)[0] || "there";
  const fromBiz = toGsmAscii(business).split(/\s+/)[0];
  return fromBiz || "there";
}

export function emergencyPlumbingTokens(input: {
  businessName: string;
  firstName?: string | null;
  previewUrl: string;
}): EmergencyPlumbingTokens {
  const onFile = businessNameOnFile(input.businessName);
  const companyName = onFile || outreachBusinessDisplay("", "plumbing shop");
  return {
    firstName: clipFirstName(input.firstName, companyName),
    companyName,
    previewUrl: toGsmAscii(input.previewUrl).trim(),
  };
}

export function renderEmergencyPlumbingEmail(
  touch: EmergencyPlumbingTouch,
  input: {
    businessName: string;
    firstName?: string | null;
    previewUrl: string;
    leadId: string;
  },
): { subject: string; text: string } {
  const tokens = emergencyPlumbingTokens(input);
  const leadId = input.leadId.trim() || tokens.companyName;
  if (touch === 1) {
    const bodyTpl = applyDeterministicSpintax(TEMPLATES.email1.body, leadId);
    const subjectTpl = fillPlaceholders(TEMPLATES.email1.subject, tokens);
    const text = toGsmAscii(fillPlaceholders(bodyTpl, tokens));
    return { subject: toGsmAscii(subjectTpl).slice(0, 200), text };
  }
  if (touch === 2) {
    const subject = toGsmAscii(fillPlaceholders(TEMPLATES.email2.subject, tokens)).slice(0, 200);
    let text = toGsmAscii(
      typeof TEMPLATES.email2.body === "function" ? TEMPLATES.email2.body(tokens) : TEMPLATES.email2.body,
    );
    text = applyDeterministicSpintax(text, leadId);
    return { subject, text };
  }
  const subject = toGsmAscii(fillPlaceholders(TEMPLATES.email3.subject, tokens)).slice(0, 200);
  let text = toGsmAscii(
    typeof TEMPLATES.email3.body === "function" ? TEMPLATES.email3.body(tokens) : TEMPLATES.email3.body,
  );
  text = applyDeterministicSpintax(text, leadId);
  return { subject, text };
}

export function renderEmergencyPlumbingSms(input: {
  businessName: string;
  firstName?: string | null;
  previewUrl: string;
  leadId: string;
}): string {
  const smsMax = SMS_SEGMENT_CHARS;
  const leadId = input.leadId.trim() || input.businessName;
  const url = toGsmAscii(input.previewUrl).trim();
  const first = clipFirstName(input.firstName, input.businessName);
  const tpl = applyDeterministicSpintax(TEMPLATES.sms, leadId);
  let company = companyLabel(input.businessName) || "your shop";
  for (let i = 0; i < 8; i += 1) {
    const text = toGsmAscii(fillPlaceholders(tpl, { firstName: first, companyName: company, previewUrl: url }));
    if (text.length <= smsMax) return text;
    const words = company.split(" ").filter(Boolean);
    if (words.length <= 1) break;
    company = words.slice(0, -1).join(" ");
  }
  const tight = toGsmAscii(fillPlaceholders(tpl, { firstName: first, companyName: company.slice(0, 22), previewUrl: url }));
  if (tight.length <= smsMax) return tight;
  const fallback = toGsmAscii(`Hey ${first}, Eric here — ${company}: ${url}`);
  if (fallback.length <= smsMax) return fallback;
  const suffix = ` ${url}`;
  const headRoom = Math.max(12, smsMax - suffix.length);
  return `${toGsmAscii(`Hey ${first}, Eric here —`).slice(0, headRoom).trimEnd()}${suffix}`;
}

/** Guardrails for cold plain-text (~50–60 words on email 1). */
export function emergencyPlumbingEmail1WordCount(text: string): number {
  return wordCount(text);
}