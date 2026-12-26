import { LEGAL_MAILING_ADDRESS } from "./legal-notices.ts";

/** Proof-first $1 offer used on landing CTAs and per-business outreach. */
export const PROOF_FIRST_OFFER = "$1 for 2 weeks (or until it books you a job)";

export const PROOF_FIRST_EMAIL_SUBJECT = "Quick preview for {business_name} in {city}";

/** Trickle Touch 1 subject B — paired with {@link PROOF_FIRST_EMAIL_SUBJECT} in alternating batches. */
export const PROOF_FIRST_EMAIL_SUBJECT_B =
  "{business_name}: 24/7 booking + daily weather ads ($1 trial)";

export type TrickleSubjectAbGroup = "a" | "b";

export const PROOF_FIRST_EMAIL_BODY = `Hey {first_name_or_team},

I put together a pre-built website for **{business_name}**—it's set up with a simple phone dashboard that works like a 24/7 booking machine.

{gap_hook} On top of booking jobs while you're on a call, it writes its own content and auto-updates your social & business pages every day using today's weather, season, and time—like {niche_weather_example}.

You can try it live for $1 for 2 weeks (or until it books you a job). After that it's $150/mo, or $1,500 once to own it outright—no contract, cancel anytime in the dashboard.

Here's your custom preview (with a quick 40-second walkthrough inside): {preview_url}

— Eric
Axiom by Gear Guardian
(Reply "stop" if you don't want any more emails from me.)`;

export const PROOF_FIRST_SMS =
  "{owner} — Axiom (rankbotapp.com) is doing $1 for 2 weeks or until it proves itself for {city} {trade} shops: 24/7 booking, weather/season updates, and easy job-photo daily posts. Want the 1-click preview link?";

export type OutreachSeason = "winter" | "spring" | "summer" | "fall";

export type OutreachLeadPersonalizationInput = {
  businessName?: string | null;
  business?: string | null;
  firstName?: string | null;
  owner?: string | null;
  city?: string | null;
  niche?: string | null;
  trade?: string | null;
  leadSlug?: string | null;
  origin?: string | null;
  previewUrl?: string | null;
  url?: string | null;
  rating?: number | null;
  reviewScore?: number | null;
  reviewCount?: number | null;
  hasWebsite?: boolean | null;
  website?: string | null;
  hasOnlineBooking?: boolean | null;
  address?: string | null;
  now?: Date;
};

export type OutreachEmailPersonalization = {
  business_name: string;
  business: string;
  city: string;
  first_name_or_team: string;
  owner: string;
  niche: string;
  trade: string;
  niche_weather_example: string;
  gap_hook: string;
  preview_url: string;
  url: string;
  address: string;
};

const CITY_FALLBACK = "your area";
export const OUTREACH_EMAIL_PUBLIC_ORIGIN = "https://rankbotapp.com";

/** Gmail / Apple Mail show these as literal asterisks in the text/plain part. */
export function stripMarkdownBold(text: string): string {
  return text.replace(/\*\*([^*]+)\*\*/g, "$1");
}

export function markdownBoldToHtml(text: string): string {
  return text.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
}

function isProductionOutreachRuntime(): boolean {
  return process.env.NODE_ENV === "production" || process.env.VERCEL_ENV === "production";
}

function hostnameOfOrigin(raw: string): string {
  const value = raw.trim();
  if (!value) return "";
  try {
    return new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`).hostname.toLowerCase();
  } catch {
    return "";
  }
}

export function isOutreachDevTunnelOrigin(raw: string | null | undefined): boolean {
  const host = hostnameOfOrigin(String(raw ?? ""));
  if (!host) return false;
  return (
    host.endsWith("trycloudflare.com") ||
    host.endsWith("ngrok.io") ||
    host.endsWith("ngrok-free.app") ||
    host === "localhost" ||
    host === "127.0.0.1"
  );
}

function originOnly(raw: string): string {
  const value = raw.trim();
  if (!value) return "";
  try {
    return new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`).origin.replace(/\/$/, "");
  } catch {
    return clip(value, 120).replace(/\/$/, "");
  }
}

/**
 * Cold-email preview origin. Production always uses rankbotapp.com.
 * trycloudflare / ngrok / localhost hosts are rewritten so a dead tunnel never ships.
 */
export function outreachEmailOrigin(raw?: string | null): string {
  const envUrl = String(process.env.NEXT_PUBLIC_APP_URL ?? "").trim();
  const candidateRaw = String(raw ?? "").trim() || envUrl;
  if (isProductionOutreachRuntime() || isOutreachDevTunnelOrigin(candidateRaw)) {
    if (isOutreachDevTunnelOrigin(candidateRaw) || isOutreachDevTunnelOrigin(envUrl)) {
      console.warn(
        "[outreach] NEXT_PUBLIC_APP_URL or preview origin is a trycloudflare/dev tunnel; using https://rankbotapp.com so cold emails do not send a dead link",
      );
    }
    return OUTREACH_EMAIL_PUBLIC_ORIGIN;
  }
  return originOnly(candidateRaw) || OUTREACH_EMAIL_PUBLIC_ORIGIN;
}

function clip(value: unknown, max = 160): string {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .trim();
}

function firstToken(value: unknown): string {
  return clip(value, 40).split(" ")[0] || "";
}

function asFiniteNumber(value: unknown): number | null {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

function normalizeSlug(value: unknown): string {
  return clip(value, 80)
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-");
}

export function outreachSeason(now: Date = new Date(), timeZone = "America/Los_Angeles"): OutreachSeason {
  const month = Number(new Intl.DateTimeFormat("en-US", { month: "numeric", timeZone }).format(now));
  if (month === 12 || month <= 2) return "winter";
  if (month <= 5) return "spring";
  if (month <= 8) return "summer";
  return "fall";
}

export function normalizeOutreachPersonalizationNiche(raw: string | null | undefined): string {
  const key = clip(raw, 40).toLowerCase();
  if (!key) return "trade";
  if (key.includes("plumb") || key.includes("drain") || key.includes("rooter")) return "plumbing";
  if (key.includes("electric")) return "electrical";
  if (key.includes("hvac") || key.includes("heat") || key.includes("cool") || /\bac\b/.test(key)) return "hvac";
  if (key.includes("auto") || key.includes("mechanic") || key.includes("car")) return "auto";
  if (key.includes("barber")) return "barber";
  if (key.includes("tattoo") || key.includes("ink")) return "tattoo";
  if (key.includes("fish")) return "fishing";
  if (key.includes("hunt")) return "hunting";
  if (key.includes("salon") || key.includes("beauty")) return "beauty";
  return key;
}

const NICHE_WEATHER: Record<string, Record<OutreachSeason, string>> = {
  plumbing: {
    winter: "frozen-pipe warnings, emergency leak repairs, and water heater replacements",
    spring: "spring leak checks, outdoor faucet repairs, and water heater swaps",
    summer: "sewer backups after storms, outdoor faucet repairs, and water heater swaps",
    fall: "freeze-prep, water heater replacements, and gutter-drain clogs",
  },
  electrical: {
    winter: "panel upgrades, generator hookups, and emergency breaker calls",
    spring: "panel upgrades, EV charger installs, and storm outage calls",
    summer: "generator hookups, A/C circuit upgrades, and emergency breaker calls",
    fall: "panel upgrades, generator hookups, and holiday-lighting circuit calls",
  },
  hvac: {
    winter: "no-heat calls, furnace tune-ups, and thermostat failures",
    spring: "AC start-ups, filter changes, and same-day comfort calls",
    summer: "no-cool calls, capacitor replacements, and same-day AC recharges",
    fall: "furnace start-ups, heat-pump checks, and thermostat swaps",
  },
  auto: {
    winter: "battery jumps, brake jobs, and check-engine diagnostics",
    spring: "brake jobs, alignments, and check-engine diagnostics",
    summer: "A/C recharge, overheating diagnostics, and brake jobs",
    fall: "battery checks, tire swaps, and check-engine diagnostics",
  },
  barber: {
    winter: "holiday walk-ins, beard trims, and last-minute chair fills",
    spring: "fade season, beard trims, and same-day chair fills",
    summer: "same-day fades, beard trims, and walk-in chair fills",
    fall: "back-to-school cuts, beard trims, and same-day chair fills",
  },
  tattoo: {
    winter: "consult bookings, healing aftercare, and flash-day slots",
    spring: "consult bookings, flash-day slots, and deposit holds",
    summer: "consult bookings, weekend flash days, and deposit holds",
    fall: "consult bookings, healed-piece touch-ups, and flash-day slots",
  },
  fishing: {
    winter: "steelhead windows, winter drift trips, and last-minute seats",
    spring: "spring Chinook windows, drift trips, and last-minute seats",
    summer: "summer steelhead windows, evening drifts, and last-minute seats",
    fall: "fall salmon windows, drift trips, and last-minute seats",
  },
  hunting: {
    winter: "late-season hunts, gear checks, and last-minute party slots",
    spring: "spring turkey hunts, scouting days, and last-minute party slots",
    summer: "early scouting days, camp dates, and last-minute party slots",
    fall: "rifle-season hunts, camp dates, and last-minute party slots",
  },
  beauty: {
    winter: "holiday color, blowouts, and last-minute chair fills",
    spring: "bridal season, color, and same-day chair fills",
    summer: "same-day color, blowouts, and walk-in chair fills",
    fall: "fall color, blowouts, and last-minute chair fills",
  },
  trade: {
    winter: "seasonal job posts, storm-day calls, and same-day bookings",
    spring: "seasonal job posts, spring demand, and same-day bookings",
    summer: "seasonal job posts, peak-season calls, and same-day bookings",
    fall: "seasonal job posts, weather-day calls, and same-day bookings",
  },
};

export function nicheWeatherExample(
  niche: string | null | undefined,
  now: Date = new Date(),
): string {
  const key = normalizeOutreachPersonalizationNiche(niche);
  const season = outreachSeason(now);
  const pack = NICHE_WEATHER[key] ?? NICHE_WEATHER.trade!;
  return pack[season];
}

function rewritePreviewAbsolute(url: string, originHint?: string | null): string {
  const trimmed = clip(url, 400);
  if (!trimmed) return "";
  if (trimmed.startsWith("/t/")) return `${outreachEmailOrigin(originHint)}${trimmed}`;
  try {
    const parsed = new URL(trimmed);
    const origin = outreachEmailOrigin(parsed.origin);
    return `${origin}${parsed.pathname}${parsed.search}`;
  } catch {
    return trimmed;
  }
}

export function personalizedPreviewUrl(input: {
  origin?: string | null;
  leadSlug?: string | null;
  previewUrl?: string | null;
  url?: string | null;
}): string {
  const explicit = clip(input.previewUrl, 400);
  if (/\/t\/[a-z0-9-]+/i.test(explicit) || explicit.startsWith("/t/")) {
    return rewritePreviewAbsolute(explicit, input.origin);
  }
  const slug = normalizeSlug(input.leadSlug);
  const origin = outreachEmailOrigin(input.origin);
  if (slug && origin) return `${origin}/t/${slug}`;
  if (slug) return `${origin || OUTREACH_EMAIL_PUBLIC_ORIGIN}/t/${slug}`;
  const fallback = clip(input.url, 400);
  if (/\/t\/[a-z0-9-]+/i.test(fallback) || fallback.startsWith("/t/")) {
    return rewritePreviewAbsolute(fallback, input.origin);
  }
  return fallback ? rewritePreviewAbsolute(fallback, input.origin) : fallback;
}

function formatRating(score: number): string {
  return Number.isInteger(score) ? String(score) : score.toFixed(1).replace(/\.0$/, "");
}

export function gapHookForLead(input: OutreachLeadPersonalizationInput): string {
  const rating = asFiniteNumber(input.rating ?? input.reviewScore);
  const reviews = Math.max(0, Math.floor(asFiniteNumber(input.reviewCount) ?? 0));
  if (rating != null && rating >= 4.5 && reviews >= 5) {
    return `Your ${formatRating(rating)} from ${reviews} reviews is already built into the top of the preview as trust.`;
  }
  const website = clip(input.website, 200);
  const hasWebsite = input.hasWebsite;
  const noWebsite = hasWebsite === false || (!website && hasWebsite !== true);
  const missingBooking = input.hasOnlineBooking === false;
  if (noWebsite || missingBooking) {
    return "I didn't see a 24/7 booking page live yet, so I mocked one up for you.";
  }
  return "It keeps Facebook and Google updated daily while you're out on jobs.";
}

export function firstNameOrTeamLine(input: OutreachLeadPersonalizationInput): string {
  const business = clip(input.businessName ?? input.business, 80);
  const rawFirst = clip(input.firstName, 80);
  if (rawFirst && rawFirst.toLowerCase() !== business.toLowerCase()) {
    return firstToken(rawFirst) || `${business} team`;
  }
  const owner = clip(input.owner, 80);
  if (owner && owner.toLowerCase() !== business.toLowerCase() && owner.split(" ").length === 1) {
    return owner;
  }
  return business ? `${business} team` : "team";
}

export function proofFirstAddress(address?: string | null): string {
  const trimmed = String(address ?? "").replace(/\s+/g, " ").trim();
  return trimmed || LEGAL_MAILING_ADDRESS;
}

export function buildOutreachEmailPersonalization(
  input: OutreachLeadPersonalizationInput,
): OutreachEmailPersonalization {
  const business = clip(input.businessName ?? input.business, 80) || "your shop";
  const city = clip(input.city, 40) || CITY_FALLBACK;
  const niche = normalizeOutreachPersonalizationNiche(input.niche ?? input.trade);
  const trade = clip(input.trade, 40) || niche;
  const greeting = firstNameOrTeamLine({ ...input, businessName: business });
  const preview = personalizedPreviewUrl(input);
  const now = input.now instanceof Date && !Number.isNaN(input.now.getTime()) ? input.now : new Date();
  return {
    business_name: business,
    business,
    city,
    first_name_or_team: greeting,
    owner: greeting,
    niche,
    trade,
    niche_weather_example: nicheWeatherExample(niche, now),
    gap_hook: gapHookForLead({ ...input, businessName: business }),
    preview_url: preview,
    url: preview,
    address: proofFirstAddress(input.address),
  };
}

function applyProofFirstTokens(
  template: string,
  tokens: OutreachLeadPersonalizationInput,
): string {
  const p = buildOutreachEmailPersonalization(tokens);
  return template
    .replaceAll("{business_name}", p.business_name)
    .replaceAll("{first_name_or_team}", p.first_name_or_team)
    .replaceAll("{gap_hook}", p.gap_hook)
    .replaceAll("{niche_weather_example}", p.niche_weather_example)
    .replaceAll("{preview_url}", p.preview_url)
    .replaceAll("{niche}", p.niche)
    .replaceAll("{business}", p.business)
    .replaceAll("{owner}", p.owner)
    .replaceAll("{city}", p.city)
    .replaceAll("{trade}", p.trade)
    .replaceAll("{address}", p.address)
    .replaceAll("{url}", p.url)
    .replace(/ in :/g, ":")
    .replace(/[ \t]{2,}/g, " ");
}

export function fillProofFirstTemplate(
  template: string,
  tokens: OutreachLeadPersonalizationInput,
): string {
  return stripMarkdownBold(applyProofFirstTokens(template, tokens));
}

export function fillProofFirstTemplateHtml(
  template: string,
  tokens: OutreachLeadPersonalizationInput,
): string {
  const filled = applyProofFirstTokens(template, tokens);
  const parts: string[] = [];
  const marked = filled.replace(/\*\*([^*]+)\*\*/g, (_, inner: string) => {
    const i = parts.length;
    parts.push(
      inner.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!),
    );
    return `\u0000BOLD${i}\u0000`;
  });
  let html = marked.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
  for (let i = 0; i < parts.length; i++) {
    html = html.replace(`\u0000BOLD${i}\u0000`, `<strong>${parts[i]}</strong>`);
  }
  return html;
}

export function renderPersonalizedOutreachEmail(input: OutreachLeadPersonalizationInput): {
  subject: string;
  body: string;
  html: string;
} {
  const subject = fillProofFirstTemplate(PROOF_FIRST_EMAIL_SUBJECT, input).slice(0, 200);
  const body = fillProofFirstTemplate(PROOF_FIRST_EMAIL_BODY, input);
  const html = fillProofFirstTemplateHtml(PROOF_FIRST_EMAIL_BODY, input);
  return { subject, body, html };
}

/** Even index → A, odd → B (order matches cockpit-approved trickle batch). */
export function trickleSubjectAbGroup(batchIndex: number): TrickleSubjectAbGroup {
  return Math.abs(Math.floor(batchIndex)) % 2 === 0 ? "a" : "b";
}

export function trickleSubjectVariantKey(group: TrickleSubjectAbGroup): string {
  return group === "a" ? "proof_a" : "proof_b";
}

export function plumbingTrickleTouch1Subject(
  input: OutreachLeadPersonalizationInput,
  group: TrickleSubjectAbGroup,
): string {
  const template = group === "b" ? PROOF_FIRST_EMAIL_SUBJECT_B : PROOF_FIRST_EMAIL_SUBJECT;
  return fillProofFirstTemplate(template, input).slice(0, 200);
}
