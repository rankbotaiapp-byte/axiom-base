import { autoRepairCampaignPath, isAutoRepairCampaign } from "./auto-repair-outreach.ts";
import { electricianCampaignPath, isElectricalCampaign } from "./electrician-outreach.ts";
import { fishingGuideCampaignPath, isFishingGuideCampaign } from "./fishing-guide-outreach.ts";
import { barberCampaignPath, isBarberCampaign } from "./barber-outreach.ts";
import { isTattooCampaign, tattooCampaignPath } from "./tattoo-outreach.ts";
import { huntingGuideCampaignPath, isHuntingGuideCampaign } from "./hunting-guide-outreach.ts";
import { hvacCampaignPath, isHvacCampaign } from "./hvac-outreach.ts";
import {
  fishingGuideHullLettering,
  fishingGuideSignOverlayStyle as fishingHullStyle,
  barberPlaqueLettering,
  barberSignOverlayStyle as barberPlaqueStyle,
  tattooPlaqueLettering,
  tattooSignOverlayStyle as tattooMatPlaqueStyle,
  huntingGuideCrestLettering,
  huntingGuideSignOverlayStyle as huntingCanopyStyle,
  formatVanCallout,
  hvacBillboardOverlayStyle as hvacBillboardStyle,
  hvacVanOverlayStyle as hvacVanStyle,
  nicheDefaultHeroConfig,
  nicheSignOverlayStyle,
} from "./niche-default-heroes.ts";
import { isPlumbingCampaign } from "./plumber-outreach.ts";

export { isHvacCampaign };

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const LEAD_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/;

function parseLeadId(value: unknown): string {
  const raw = String(value ?? "").trim();
  return LEAD_ID.test(raw) ? raw : "";
}

function isLeadSlug(value: string): boolean {
  return SLUG.test(value);
}

/** Neutral trust chips when a named plumber is not license-verified. */
export const LANDING_NEUTRAL_BADGE = "Fast Local Dispatch · Upfront Pricing";
export const LANDING_NEUTRAL_TRUST = ["Fast Local Dispatch", "Upfront Pricing"] as const;
export const LANDING_VERIFIED_TRUST = ["Licensed & insured", "24/7 live dispatch"] as const;

export type LandingPreviewInput = {
  leadId?: string;
  leadSlug?: string;
  businessName?: string;
  phone?: string;
  city?: string;
  email?: string;
  trade?: string;
};

export type LandingLeadRecord = {
  id: string;
  slug: string;
  businessName: string;
  phone: string;
  email: string;
  city: string;
  trade: string;
  licenseVerified: boolean;
  /** Approved custom hero from /master (`source: "custom"`), else the lead's stable plumbing sheet tile. */
  hero?: {
    source: "custom" | "niche_default" | "sheet_tile" | "default";
    stillUrl: string;
    videoUrl: string;
    tileId?: string;
    overlay?: boolean;
  };
};

export function defaultPlumbingLandingLead(slug: string): LandingLeadRecord {
  return {
    id: "",
    slug,
    businessName: "",
    phone: "",
    email: "",
    city: "",
    trade: "plumbing",
    licenseVerified: false,
  };
}

/** Business name + formatted phone for the illuminated switchgear nameplate (electrical). */
export function electricalNameplateCopy(businessName: string, phone: string): string {
  return formatVanCallout(businessName, phone);
}

/** Calibrated nameplate box on the switchgear header (`niche-default-heroes` electrical preset). */
export function electricalNameplateOverlayStyle(): Record<string, string> {
  return nicheSignOverlayStyle(nicheDefaultHeroConfig("electrical").overlay.sign);
}

/** Business name on the HVAC fascia billboard. */
export function hvacBillboardCopy(businessName: string): string {
  return businessName.replace(/\s+/g, " ").trim();
}

/** Business · phone on the sprinter van quarter panel. */
export function hvacVanPanelCopy(businessName: string, phone: string): string {
  return formatVanCallout(businessName, phone);
}

export function hvacBillboardOverlayStyle(): Record<string, string> {
  return hvacBillboardStyle();
}

export function hvacVanOverlayStyle(): Record<string, string> {
  return hvacVanStyle();
}

/** Business name + formatted phone on the brick-wall shop sign (auto repair). */
export function autoRepairSignCopy(businessName: string, phone: string): string {
  return formatVanCallout(businessName, phone);
}

export function autoRepairSignOverlayStyle(): Record<string, string> {
  return nicheSignOverlayStyle(nicheDefaultHeroConfig("auto_repair").overlay.sign);
}

/** Drift-boat hull lettering (business uppercase + phone beneath). */
export function fishingGuideHullCopy(businessName: string, phone: string): {
  businessLine: string;
  phoneLine: string;
} {
  return fishingGuideHullLettering(businessName, phone);
}

export function fishingGuideSignOverlayStyle(): Record<string, string> {
  return fishingHullStyle();
}

/** Personalized fishing guide outreach storefront (`/t/{slug}?niche=fishing_guide`). */
/** Canopy crest copy (business + phone beneath). */
export function huntingGuideCrestCopy(businessName: string, phone: string): {
  businessLine: string;
  phoneLine: string;
} {
  return huntingGuideCrestLettering(businessName, phone);
}

export function huntingGuideSignOverlayStyle(): Record<string, string> {
  return huntingCanopyStyle();
}

export function barberPlaqueCopy(businessName: string, phone: string): {
  businessLine: string;
  phoneLine: string;
} {
  return barberPlaqueLettering(businessName, phone);
}

export function barberSignOverlayStyle(): Record<string, string> {
  return barberPlaqueStyle();
}

export function tattooPlaqueCopy(businessName: string, phone: string): {
  businessLine: string;
  phoneLine: string;
} {
  return tattooPlaqueLettering(businessName, phone);
}

export function tattooSignOverlayStyle(): Record<string, string> {
  return tattooMatPlaqueStyle();
}

/** Personalized tattoo outreach storefront (`/t/{slug}?niche=tattoo`). */
export function tattooLandingPreviewPath(lead: LandingPreviewInput): string {
  const slug =
    (lead.leadSlug ?? "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64) || "obsidian-ink";
  const path = tattooCampaignPath(slug, { greet: true });
  const url = new URL(path, "http://localhost/");
  const leadId = parseLeadId(lead.leadId);
  if (leadId) url.searchParams.set("lead", leadId);
  const business = (lead.businessName ?? "").trim().slice(0, 80);
  if (business) url.searchParams.set("biz", business);
  const phone = (lead.phone ?? "").trim().slice(0, 40);
  if (phone) url.searchParams.set("phone", phone);
  const city = (lead.city ?? "").trim().slice(0, 80);
  if (city) url.searchParams.set("city", city);
  return `${url.pathname}${url.search}`;
}

/** Personalized barber outreach storefront (`/t/{slug}?niche=barber`). */
export function barberLandingPreviewPath(lead: LandingPreviewInput): string {
  const slug =
    (lead.leadSlug ?? "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64) || "rogue-valley-fades";
  const path = barberCampaignPath(slug, { greet: true });
  const url = new URL(path, "http://localhost/");
  const leadId = parseLeadId(lead.leadId);
  if (leadId) url.searchParams.set("lead", leadId);
  const business = (lead.businessName ?? "").trim().slice(0, 80);
  if (business) url.searchParams.set("biz", business);
  const phone = (lead.phone ?? "").trim().slice(0, 40);
  if (phone) url.searchParams.set("phone", phone);
  const city = (lead.city ?? "").trim().slice(0, 80);
  if (city) url.searchParams.set("city", city);
  return `${url.pathname}${url.search}`;
}

/** Personalized hunting guide outreach storefront (`/t/{slug}?niche=hunting_guide`). */
export function huntingGuideLandingPreviewPath(lead: LandingPreviewInput): string {
  const slug =
    (lead.leadSlug ?? "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64) || "rogue-valley-outfitters";
  const path = huntingGuideCampaignPath(slug, { greet: true });
  const url = new URL(path, "http://localhost/");
  const leadId = parseLeadId(lead.leadId);
  if (leadId) url.searchParams.set("lead", leadId);
  const business = (lead.businessName ?? "").trim().slice(0, 80);
  if (business) url.searchParams.set("biz", business);
  const phone = (lead.phone ?? "").trim().slice(0, 40);
  if (phone) url.searchParams.set("phone", phone);
  const city = (lead.city ?? "").trim().slice(0, 80);
  if (city) url.searchParams.set("city", city);
  return `${url.pathname}${url.search}`;
}

export function fishingGuideLandingPreviewPath(lead: LandingPreviewInput): string {
  const slug =
    (lead.leadSlug ?? "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64) || "rogue-river-guides";
  const path = fishingGuideCampaignPath(slug, { greet: true });
  const url = new URL(path, "http://localhost/");
  const leadId = parseLeadId(lead.leadId);
  if (leadId) url.searchParams.set("lead", leadId);
  const business = (lead.businessName ?? "").trim().slice(0, 80);
  if (business) url.searchParams.set("biz", business);
  const phone = (lead.phone ?? "").trim().slice(0, 40);
  if (phone) url.searchParams.set("phone", phone);
  const city = (lead.city ?? "").trim().slice(0, 80);
  if (city) url.searchParams.set("city", city);
  return `${url.pathname}${url.search}`;
}

/** Personalized auto repair outreach storefront (`/t/{slug}?niche=auto_repair`). */
export function autoRepairLandingPreviewPath(lead: LandingPreviewInput): string {
  const slug =
    (lead.leadSlug ?? "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64) || "rogue-auto";
  const path = autoRepairCampaignPath(slug, { greet: true });
  const url = new URL(path, "http://localhost/");
  const leadId = parseLeadId(lead.leadId);
  if (leadId) url.searchParams.set("lead", leadId);
  const business = (lead.businessName ?? "").trim().slice(0, 80);
  if (business) url.searchParams.set("biz", business);
  const phone = (lead.phone ?? "").trim().slice(0, 40);
  if (phone) url.searchParams.set("phone", phone);
  const city = (lead.city ?? "").trim().slice(0, 80);
  if (city) url.searchParams.set("city", city);
  return `${url.pathname}${url.search}`;
}

/** Personalized HVAC outreach storefront (`/t/{slug}?niche=hvac`). */
export function hvacLandingPreviewPath(lead: LandingPreviewInput): string {
  const slug =
    (lead.leadSlug ?? "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64) || "rogue-hvac";
  const path = hvacCampaignPath(slug, { greet: true });
  const url = new URL(path, "http://localhost/");
  const leadId = parseLeadId(lead.leadId);
  if (leadId) url.searchParams.set("lead", leadId);
  const business = (lead.businessName ?? "").trim().slice(0, 80);
  if (business) url.searchParams.set("biz", business);
  const phone = (lead.phone ?? "").trim().slice(0, 40);
  if (phone) url.searchParams.set("phone", phone);
  const city = (lead.city ?? "").trim().slice(0, 80);
  if (city) url.searchParams.set("city", city);
  return `${url.pathname}${url.search}`;
}

/** Personalized electrician outreach storefront (`/t/{slug}?niche=electrical`). */
export function electricalLandingPreviewPath(lead: LandingPreviewInput): string {
  const slug =
    (lead.leadSlug ?? "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64) || "cascade-electric";
  const path = electricianCampaignPath(slug, { greet: true });
  const url = new URL(path, "http://localhost/");
  const leadId = parseLeadId(lead.leadId);
  if (leadId) url.searchParams.set("lead", leadId);
  const business = (lead.businessName ?? "").trim().slice(0, 80);
  if (business) url.searchParams.set("biz", business);
  const phone = (lead.phone ?? "").trim().slice(0, 40);
  if (phone) url.searchParams.set("phone", phone);
  const city = (lead.city ?? "").trim().slice(0, 80);
  if (city) url.searchParams.set("city", city);
  return `${url.pathname}${url.search}`;
}

/** Personalized plumber carousel or electrical `/t` outreach preview. */
export function landingPreviewPath(lead: LandingPreviewInput): string {
  const trade = (lead.trade ?? "").trim();
  if (isHvacCampaign(trade)) return hvacLandingPreviewPath(lead);
  if (isAutoRepairCampaign(trade)) return autoRepairLandingPreviewPath(lead);
  if (isFishingGuideCampaign(trade)) return fishingGuideLandingPreviewPath(lead);
  if (isHuntingGuideCampaign(trade)) return huntingGuideLandingPreviewPath(lead);
  if (isBarberCampaign(trade)) return barberLandingPreviewPath(lead);
  if (isTattooCampaign(trade)) return tattooLandingPreviewPath(lead);
  if (isElectricalCampaign(trade)) return electricalLandingPreviewPath(lead);
  const params = new URLSearchParams();
  const leadId = parseLeadId(lead.leadId);
  if (leadId) params.set("lead_id", leadId);
  const business = (lead.businessName ?? "").trim().slice(0, 80);
  const slug = (lead.leadSlug ?? "").trim().slice(0, 64);
  if (business) params.set("b", business);
  else if (slug) params.set("b", slug);
  const phone = (lead.phone ?? "").trim().slice(0, 40);
  if (phone) params.set("phone", phone);
  const city = (lead.city ?? "").trim().slice(0, 80);
  if (city) params.set("city", city);
  const email = (lead.email ?? "").trim().slice(0, 120);
  if (email) params.set("email", email);
  params.set("trade", "plumbing");
  return `/?${params.toString()}`;
}

export function landingPreviewUrl(origin: string, lead: LandingPreviewInput): string {
  const base = origin.replace(/\/$/, "") || "http://localhost";
  return new URL(landingPreviewPath(lead), `${base}/`).toString();
}

export function shouldUseLandingPreview(trade?: string | null): boolean {
  return isPlumbingCampaign(trade);
}

export function plumbingTrustLabels(licenseVerified: boolean): readonly string[] {
  return licenseVerified ? LANDING_VERIFIED_TRUST : LANDING_NEUTRAL_TRUST;
}

export function plumbingHeroBadge(licenseVerified: boolean): string {
  return licenseVerified ? "24/7 Emergency · Instant dispatch" : LANDING_NEUTRAL_BADGE;
}

export function parseLandingLeadQuery(source: Record<string, unknown>): {
  leadId: string;
  slug: string;
} {
  const leadId = parseLeadId(source.lead_id) || parseLeadId(source.lead) || parseLeadId(source.id);
  const slugRaw = String(source.slug ?? "").trim().toLowerCase();
  const slug = isLeadSlug(slugRaw) ? slugRaw : "";
  return { leadId, slug };
}