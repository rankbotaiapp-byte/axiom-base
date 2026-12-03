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
    `Your live {business} storefront is ready: {url}\n24/7 AI booking talks visitors into locking a time and texts your phone seconds after a job is booked. ${PLUMBING_OFFER_HOOK}.`,
  emailSubject: "{business}: your storefront is live — $1 until it books you a real job",
  emailBody:
    "Hi {owner},\n\nYour {business} storefront is already built and live:\n{url}\n\nWhat it does while you're on a job:\n" +
    "• Talks visitors into booking — answers questions 24/7, locks a time on your schedule, and texts your cell seconds after the job is booked.\n" +
    "• Posts for you every day — creates and schedules daily social and business posts on its own. Nothing goes live until you give it a 1-tap approval.\n" +
    "• Already yours — your business name, phone number and plumbing visuals are on it.\n\n" +
    "The offer: $1 for 14 days, or until Axiom books you a real job. After that it's $150/month flat, or $1,500 once to own it forever with zero monthly bills.\n\n" +
    "Eric's welcome: {founder_video}\nShop loop: {video}",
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
      "Hi {owner},\n\n{business} in {city} has a 24/7 booking page with after-hours dispatch.\n\n$1 for 14 days or until it books you a real job · then $150/mo flat or $1,500 once to own it.\n\n{url}\n\nEric welcome: {founder_video}\nTrade film: {video}\n",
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
