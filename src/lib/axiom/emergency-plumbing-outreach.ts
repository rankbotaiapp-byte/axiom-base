/**
 * Emergency Plumbing cold outreach: 3 plain-text emails + SMS touch.
 * Deterministic spintax per lead id so no two sends are byte-identical.
 */
import { toGsmAscii, wordCount } from "./conversion-copy.ts";
import {
  businessNameOnFile,
  outreachBusinessDisplay,
  scrubUnresolvedOutreachPlaceholders,
} from "./outreach-addressing.ts";
import {
  fillProofFirstTemplate,
  proofFirstAddress,
  PROOF_FIRST_EMAIL_BODY,
  PROOF_FIRST_EMAIL_SUBJECT,
  PROOF_FIRST_SMS,
} from "./outreach-proof-first.ts";

export type EmergencyPlumbingTokens = {
  firstName: string;
  companyName: string;
  previewUrl: string;
  city: string;
  trade: string;
  address: string;
};

export type EmergencyPlumbingTouch = 1 | 2 | 3;

const EMAIL2_BODY = (
  t: EmergencyPlumbingTokens,
) => `Hey ${t.companyName} team,

Here is the live preview for ${t.companyName}:
${t.previewUrl}

Unlock it for $1 for 2 weeks — or until Axiom proves itself. Then $150/mo flat or $1,500 once to own it.

— Eric`;

const EMAIL3_BODY = (t: EmergencyPlumbingTokens) => `Hey ${t.companyName} team,

I'm releasing the ${t.companyName} preview in 48 hours. Last chance to look:
${t.previewUrl}

— Eric`;

const TEMPLATES = {
  email1: {
    subject: PROOF_FIRST_EMAIL_SUBJECT,
    body: PROOF_FIRST_EMAIL_BODY,
  },
  sms: PROOF_FIRST_SMS,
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
    fillProofFirstTemplate(template, {
      business: tokens.companyName,
      owner: tokens.firstName,
      firstName: tokens.firstName,
      city: tokens.city,
      trade: tokens.trade,
      niche: "plumbing",
      address: tokens.address,
      url: tokens.previewUrl,
      previewUrl: tokens.previewUrl,
    })
      .replaceAll("{{first_name}}", tokens.firstName)
      .replaceAll("{{company_name}}", tokens.companyName)
      .replaceAll("{{preview_url}}", tokens.previewUrl)
      .replaceAll("{{city}}", tokens.city)
      .replaceAll("{{trade}}", tokens.trade)
      .replaceAll("{{address}}", tokens.address),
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
  city?: string | null;
}): EmergencyPlumbingTokens {
  const onFile = businessNameOnFile(input.businessName);
  const companyName = onFile || outreachBusinessDisplay("", "plumbing shop");
  return {
    firstName: clipFirstName(input.firstName, companyName),
    companyName,
    previewUrl: toGsmAscii(input.previewUrl).trim(),
    city: toGsmAscii(String(input.city ?? "")).trim(),
    trade: "plumbing",
    address: proofFirstAddress(),
  };
}

export function renderEmergencyPlumbingEmail(
  touch: EmergencyPlumbingTouch,
  input: {
    businessName: string;
    firstName?: string | null;
    city?: string | null;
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
  city?: string | null;
  previewUrl: string;
  leadId: string;
}): string {
  const leadId = input.leadId.trim() || input.businessName;
  const tokens = emergencyPlumbingTokens(input);
  const tpl = applyDeterministicSpintax(TEMPLATES.sms, leadId);
  return toGsmAscii(fillPlaceholders(tpl, tokens));
}

/** Guardrails for cold plain-text (~50–60 words on email 1). */
export function emergencyPlumbingEmail1WordCount(text: string): number {
  return wordCount(text);
}