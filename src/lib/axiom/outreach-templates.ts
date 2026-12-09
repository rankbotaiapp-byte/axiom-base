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
  "$1 for 14 days or until it books you a real job, then $150/mo or $1,500 once to own it forever";

/**
 * Emergency Plumbing batch (20,330 leads). SMS touch 1 is ultra-short and leads with the
 * personalized preview link; the email carries the full value stack. The STOP / opt-out
 * footer is appended by finalizeOutreachBody at send time.
 */
export const PLUMBING_OUTREACH_TEMPLATES: OutreachTemplateDraft = {
  text:
    "Hey {owner}, Eric here — I built a 24/7 booking site for {business} so after-hours burst pipes skip voicemail. 15-sec look: {url}",
  emailSubject: "{business} website",
  emailBody:
    "Hey {business} team,\n\nI went ahead and built a custom website for {business} that answers missed calls, texts leads back in seconds, and books emergency plumbing jobs 24/7 while you're on a truck.\n\nYour business name and phone number are already loaded on it. Want me to send the link over?",
};

export function outreachTemplatesForNiche(niche: string): OutreachTemplateDraft {
  const id = (niche || "").trim().toLowerCase();
  if (id === "plumbing" || id === "emergency plumbing" || id.includes("plumb")) {
    return PLUMBING_OUTREACH_TEMPLATES;
  }
  return {
    text:
      "{owner} — {business} · $1 until it books you a real job, AI books 24/7, then $150/mo or $1,500 once.\nEric: {founder_video}\nPreview: {url}",
    emailSubject: "{owner} — {business} is live to book jobs",
    emailBody:
      "Hey {business} team,\n\n{business} in {city} has a 24/7 booking page with after-hours dispatch.\n\n$1 for 14 days or until it books you a real job · then $150/mo flat or $1,500 once to own it.\n\n{url}\n\nEric welcome: {founder_video}\nTrade film: {video}\n",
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
}): {
  business: string;
  owner: string;
  trade: string;
  city: string;
  county: string;
  url: string;
  video: string;
  video_thumb: string;
  founder_video: string;
  founder_poster: string;
  heroPath: string;
} {
  const niche = "plumbing";
  const trade = outreachNicheLabel(niche);
  const heroPath = outreachNicheHero(niche) || PLUMBING_EMERGENCY_HERO;
  const origin = input.origin.replace(/\/$/, "");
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
  const video = heroPath.startsWith("http") ? heroPath : `${origin}${heroPath}`;
  const founder = founderMediaUrls(origin);
  return {
    business: input.businessName,
    owner: input.owner || input.businessName,
    trade,
    city: input.city || "",
    county: input.county || "",
    url,
    video,
    video_thumb: `${origin}${PLUMBING_EMERGENCY_POSTER}`,
    founder_video: founder.founder_video,
    founder_poster: founder.founder_poster,
    heroPath,
  };
}

export function renderPlumbingOutreach(
  channel: "sms" | "email",
  tokens: ReturnType<typeof plumbingCampaignTokens>,
): { subject: string; body: string } {
  const draft = PLUMBING_OUTREACH_TEMPLATES;
  // renderOutreachMessage does not know the founder tokens; fill them first so the
  // welcome film link never ships as a literal "{founder_video}".
  const fill = (template: string) =>
    renderOutreachMessage(
      template
        .replaceAll("{founder_video}", tokens.founder_video)
        .replaceAll("{founder_poster}", tokens.founder_poster),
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
