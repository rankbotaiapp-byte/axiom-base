import { scrubUnresolvedOutreachPlaceholders } from "./outreach-addressing";
import { cockpitPreviewUrl } from "./daily-cockpit";

export type MorningOutreachCopyInput = {
  businessName: string;
  leadSlug: string;
  niche?: string | null;
  previewUrl?: string;
  firstName?: string | null;
  contactName?: string | null;
  city?: string | null;
};

export const MORNING_EMAIL_SUBJECT_TEMPLATE =
  "Built {{businessName}} a self-running booking site ($1 trial)";

const EMAIL_BODY_TEMPLATE = `Hey {{firstName}},

I built a preview site for {{businessName}} here in {{city}}.

It's a 24/7 booking website that runs completely on its own in the background:
- Creates and updates your daily social & business account posts as live ads
- Lets you change the look of your site just by uploading/texting to your synced number
- Handles booking and scheduling automatically and notifies you the second a job is confirmed

You can run it for $1 for 14 days—or until Axiom books your first job.

Take a look at {{businessName}}'s preview: {{previewUrl}}

– Eric
Axiom by Gear Guardian
(541) 229-3972

Reply "stop" if you don't want follow-ups.`;

const SMS_BODY_TEMPLATE = `{{businessName}}—built you a 24/7 booking site that runs on autopilot, posts daily social & business ads, restyles via text/upload to your synced number, and texts you when a job's confirmed. $1 for 14 days—or until Axiom books your first job. {{previewUrl}}`;

function fillTemplate(template: string, vars: Record<string, string>): string {
  let out = template;
  for (const [key, value] of Object.entries(vars)) {
    out = out.split(`{{${key}}}`).join(value);
  }
  return scrubUnresolvedOutreachPlaceholders(out);
}

export function resolveMorningOutreachFirstName(
  businessName: string,
  contactName?: string | null,
  firstName?: string | null,
): string {
  const explicit = String(firstName ?? "").trim();
  if (explicit) return explicit;
  const contact = String(contactName ?? "").trim();
  if (contact) {
    const word = contact.split(/\s+/)[0] ?? "";
    if (word) return word;
  }
  const biz = businessName.trim() || "your shop";
  return `${biz} team`;
}

export function resolveMorningOutreachCity(city?: string | null): string {
  const place = String(city ?? "").trim();
  if (!place || /^your\s+area$/i.test(place)) return "your area";
  return place;
}

export function morningOutreachPreviewUrl(leadSlug: string, niche?: string | null): string {
  const slug = leadSlug.trim();
  if (!slug) return cockpitPreviewUrl("preview", niche);
  return cockpitPreviewUrl(slug, niche);
}

export function renderMorningOutreachEmail(input: MorningOutreachCopyInput): { subject: string; text: string } {
  const businessName = input.businessName.trim() || "your shop";
  const previewUrl = (input.previewUrl ?? "").trim() || morningOutreachPreviewUrl(input.leadSlug, input.niche);
  const firstName = resolveMorningOutreachFirstName(businessName, input.contactName, input.firstName);
  const city = resolveMorningOutreachCity(input.city);
  const subject = fillTemplate(MORNING_EMAIL_SUBJECT_TEMPLATE, { businessName });
  const text = fillTemplate(EMAIL_BODY_TEMPLATE, {
    businessName,
    firstName,
    city,
    previewUrl,
  });
  return { subject, text };
}

export function renderMorningOutreachSms(input: MorningOutreachCopyInput): string {
  const businessName = input.businessName.trim() || "Your shop";
  const previewUrl = (input.previewUrl ?? "").trim() || morningOutreachPreviewUrl(input.leadSlug, input.niche);
  return fillTemplate(SMS_BODY_TEMPLATE, { businessName, previewUrl });
}