/**
 * First-party Axiom brand Autopilot (`rankbotapp.com`) — pure captions, UTMs, channel labels.
 */

import { gbpSafeSummary } from "./autopilot-caption.ts";
import type { SocialPublishTarget } from "./autopilot-publish.ts";
import { stripUrlsAndPhones } from "./autopilot-caption.ts";
import type { DemandNiche } from "./demand-radar.ts";

export const AXIOM_BRAND_HOST = "rankbotapp.com";
export const AXIOM_BRAND_ORIGIN = "https://www.rankbotapp.com";

export const AXIOM_BRAND_UTM = {
  source: "autopilot",
  medium: "social",
  campaign: "axiom_brand",
} as const;

export type AxiomBrandFunnelMode = "homeowner_booking" | "b2b_contractor";

export const AXIOM_BRAND_CHANNELS: readonly SocialPublishTarget[] = [
  "web_storefront",
  "facebook",
  "instagram",
  "google_business",
];

export type AxiomBrandChannelRow = {
  target: SocialPublishTarget;
  label: string;
  connected: boolean;
  ownerGranted: boolean;
  autopilotEnabled: boolean;
  status: string;
  expiresAt: string | null;
  gateReason: string | null;
};

export function axiomBrandChannelLabel(target: SocialPublishTarget): string {
  if (target === "web_storefront") return "Web storefront (rankbotapp.com)";
  if (target === "facebook") return "Facebook Page";
  if (target === "instagram") return "Instagram Business";
  return "Google Business Profile";
}

/** Landing URL with tile + post attribution for Axiom brand funnels. */
export function axiomBrandFunnelUrl(input: {
  origin?: string;
  tileId: string;
  sheetId: string;
  postHash: string;
  mode: AxiomBrandFunnelMode;
}): string {
  const base = (input.origin || AXIOM_BRAND_ORIGIN).replace(/\/$/, "");
  const url = new URL("/", `${base}/`);
  url.searchParams.set("utm_source", AXIOM_BRAND_UTM.source);
  url.searchParams.set("utm_medium", AXIOM_BRAND_UTM.medium);
  url.searchParams.set("utm_campaign", AXIOM_BRAND_UTM.campaign);
  url.searchParams.set("tile_id", input.tileId);
  url.searchParams.set("collage_hash", input.postHash);
  url.searchParams.set("sheet_id", input.sheetId);
  url.searchParams.set("funnel", input.mode === "b2b_contractor" ? "b2b" : "owner");
  return url.toString();
}

function nicheLabel(niche: DemandNiche): string {
  const map: Record<string, string> = {
    plumbing: "plumbing",
    electrical: "electrical",
    hvac: "HVAC",
    auto: "auto repair",
    barber: "barber",
    tattoo: "tattoo",
    fishing_guide: "fishing guide",
    hunting_guide: "hunting guide",
  };
  return map[niche] || niche.replace(/_/g, " ");
}

export function axiomBrandCaption(input: {
  mode: AxiomBrandFunnelMode;
  niche: DemandNiche;
  headline: string;
  theme: string;
  city: string;
  contractorSummary?: string;
  funnelUrl: string;
  /** When true, omit raw URLs (GBP summary). */
  gbpBody?: boolean;
}): string {
  const city = (input.city || "your area").trim();
  const hook = input.headline.trim() || `Local ${nicheLabel(input.niche)} demand this week`;
  const proof = (input.contractorSummary || "").trim();

  let body: string;
  if (input.mode === "b2b_contractor") {
    body = [
      `${hook} — built for ${nicheLabel(input.niche)} crews in ${city}.`,
      "Axiom runs 24/7 booking rescue, daily social proof, and a $1 fourteen-day unlock before flat $150/mo.",
      proof ? proof : "Stop losing after-hours calls to voicemail.",
      "See how owner-ready storefronts book while you sleep.",
    ].join(" ");
  } else {
    body = [
      hook,
      `Real ${nicheLabel(input.niche)} crews in ${city} — book online without the phone tag.`,
      proof ? proof : "Emergency-friendly scheduling when the pipe, panel, or AC acts up.",
    ].join(" ");
  }

  const social = stripUrlsAndPhones(body);
  if (input.gbpBody) {
    return gbpSafeSummary(social).slice(0, 1500);
  }
  const withLink = `${social} ${input.funnelUrl}`.replace(/\s+/g, " ").trim();
  return withLink.slice(0, 420);
}

export function parseAxiomBrandFunnelMode(raw: unknown): AxiomBrandFunnelMode {
  const value = String(raw || "").trim().toLowerCase();
  return value === "b2b_contractor" || value === "b2b" ? "b2b_contractor" : "homeowner_booking";
}

export function channelsForBrandPost(
  selected: readonly SocialPublishTarget[] | undefined,
  allowed: readonly SocialPublishTarget[],
): SocialPublishTarget[] {
  const pool = selected?.length ? selected : [...AXIOM_BRAND_CHANNELS];
  const ok = new Set(allowed);
  const out = pool.filter((target) => ok.has(target));
  return out.length ? out : allowed.length ? [...allowed] : ["web_storefront"];
}