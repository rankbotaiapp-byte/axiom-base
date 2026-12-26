/**
 * Niche-specific outreach SMS / email builders.
 * Plumbing campaign templates pin the Emergency Plumbing cinematic + /demo/plumbing storefront.
 */
import {
  demoStorefrontPath,
  outreachNicheHero,
  outreachNicheLabel,
} from "./outreach-niche-batch.ts";
import { renderOutreachMessage } from "./funnel.ts";
import { founderMediaUrls } from "./founder-welcome";
import {
  fillProofFirstTemplate,
  proofFirstAddress,
  personalizedPreviewUrl,
  outreachEmailOrigin,
  PROOF_FIRST_EMAIL_BODY,
  PROOF_FIRST_EMAIL_SUBJECT,
  PROOF_FIRST_SMS,
} from "./outreach-proof-first.ts";

export const PLUMBING_EMERGENCY_HERO = "/media/axio-plumber-hero.mp4";
export const PLUMBING_EMERGENCY_HERO_MOBILE = "/media/axio-plumber-hero-mobile.mp4";
export const PLUMBING_EMERGENCY_POSTER = "/media/axio-plumber-hero.jpg";

export type OutreachTemplateDraft = {
  text: string;
  emailSubject: string;
  emailBody: string;
};

/** Risk-reversal offer every plumbing touch carries (matches the landing hero + pricing). */
export const PLUMBING_OFFER_HOOK =
  "$1 for 2 weeks (or until it books you a job), then $150/mo or $1,500 once to own it outright";

/**
 * Emergency Plumbing batch (20,330 leads). SMS touch 1 is ultra-short and leads with the
 * personalized preview link; the email carries the full value stack. The STOP / opt-out
 * footer is appended by finalizeOutreachBody at send time.
 */
export const PLUMBING_OUTREACH_TEMPLATES: OutreachTemplateDraft = {
  text: PROOF_FIRST_SMS,
  emailSubject: PROOF_FIRST_EMAIL_SUBJECT,
  emailBody: PROOF_FIRST_EMAIL_BODY,
};

export function outreachTemplatesForNiche(niche: string): OutreachTemplateDraft {
  const id = (niche || "").trim().toLowerCase();
  if (id === "plumbing" || id === "emergency plumbing" || id.includes("plumb")) {
    return PLUMBING_OUTREACH_TEMPLATES;
  }
  return {
    text: PROOF_FIRST_SMS,
    emailSubject: PROOF_FIRST_EMAIL_SUBJECT,
    emailBody: PROOF_FIRST_EMAIL_BODY,
  };
}

export function plumbingCampaignTokens(input: {
  origin: string;
  businessName: string;
  leadSlug?: string;
  leadId?: string;
  city?: string;
  county?: string;
  phone?: string;
  email?: string;
  owner?: string;
  firstName?: string;
  rating?: number | null;
  reviewCount?: number | null;
  hasWebsite?: boolean | null;
  website?: string | null;
  hasOnlineBooking?: boolean | null;
}): {
  business: string;
  owner: string;
  firstName: string;
  trade: string;
  city: string;
  county: string;
  url: string;
  preview_url: string;
  video: string;
  video_thumb: string;
  founder_video: string;
  founder_poster: string;
  heroPath: string;
  address: string;
  rating: number | null;
  reviewCount: number | null;
  hasWebsite: boolean | null;
  website: string;
  hasOnlineBooking: boolean | null;
  leadSlug: string;
  origin: string;
} {
  const niche = "plumbing";
  const trade = outreachNicheLabel(niche);
  const heroPath = outreachNicheHero(niche) || PLUMBING_EMERGENCY_HERO;
  const origin = input.origin.replace(/\/$/, "");
  const previewOrigin = outreachEmailOrigin(origin);
  const demoPath = demoStorefrontPath({
    niche,
    businessName: input.businessName,
    leadSlug: input.leadSlug,
    leadId: input.leadId,
    city: input.city,
    county: input.county,
    phone: input.phone,
    email: input.email,
    tradeLabel: trade,
  });
  const url = `${origin}${demoPath}`;
  const preview_url = personalizedPreviewUrl({
    origin: previewOrigin,
    leadSlug: input.leadSlug,
    url,
  });
  const video = heroPath.startsWith("http") ? heroPath : `${origin}${heroPath}`;
  const founder = founderMediaUrls(origin);
  return {
    business: input.businessName,
    owner: input.owner || input.firstName || input.businessName,
    firstName: input.firstName || "",
    trade,
    city: input.city || "",
    county: input.county || "",
    url,
    preview_url,
    video,
    video_thumb: `${origin}${PLUMBING_EMERGENCY_POSTER}`,
    founder_video: founder.founder_video,
    founder_poster: founder.founder_poster,
    heroPath,
    address: proofFirstAddress(),
    rating: input.rating ?? null,
    reviewCount: input.reviewCount ?? null,
    hasWebsite: input.hasWebsite ?? null,
    website: input.website || "",
    hasOnlineBooking: input.hasOnlineBooking ?? null,
    leadSlug: input.leadSlug || "",
    origin,
  };
}

export function renderPlumbingOutreach(
  channel: "sms" | "email",
  tokens: ReturnType<typeof plumbingCampaignTokens>,
): { subject: string; body: string } {
  const draft = PLUMBING_OUTREACH_TEMPLATES;
  // Founder tokens first, then proof-first personalization (city / gap / weather / /t/{slug}).
  const fill = (template: string) =>
    renderOutreachMessage(
      fillProofFirstTemplate(
        template
          .replaceAll("{founder_video}", tokens.founder_video)
          .replaceAll("{founder_poster}", tokens.founder_poster),
        {
          businessName: tokens.business,
          owner: tokens.owner,
          firstName: tokens.firstName,
          city: tokens.city,
          trade: tokens.trade,
          niche: "plumbing",
          address: tokens.address,
          url: tokens.url,
          previewUrl: tokens.preview_url,
          origin: tokens.origin,
          leadSlug: tokens.leadSlug,
          rating: tokens.rating,
          reviewCount: tokens.reviewCount,
          hasWebsite: tokens.hasWebsite,
          website: tokens.website,
          hasOnlineBooking: tokens.hasOnlineBooking,
        },
      ),
      tokens,
    );
  if (channel === "sms") {
    return { subject: "", body: fill(draft.text) };
  }
  return {
    subject: fill(draft.emailSubject).slice(0, 200),
    body: fill(draft.emailBody),
  };
}
