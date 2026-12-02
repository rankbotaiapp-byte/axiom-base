/**
 * Daily Outreach & Hero Upgrade Cockpit (/master): pure rules shared by the desk,
 * the API and the queue sender, so the email Eric previews is the email that sends.
 */
import { LEGAL_BUSINESS } from "./legal-notices";

/** Warm-up batch sizes offered in Step 1, and the hard daily send ceiling. */
export const WARMUP_BATCH_SIZES = [10, 15, 20] as const;
export type WarmupBatchSize = (typeof WARMUP_BATCH_SIZES)[number];
export const WARMUP_DAILY_CAP = 20;

/** Public CTA host, as written in the outreach spec. */
export const COCKPIT_PUBLIC_ORIGIN = "https://rankbotapp.com";

export function parseWarmupBatchSize(value: unknown): WarmupBatchSize {
  const n = Math.round(Number(value));
  return (WARMUP_BATCH_SIZES as readonly number[]).includes(n) ? (n as WarmupBatchSize) : 10;
}

export function isValidLeadEmail(value: string | null | undefined): boolean {
  const email = (value ?? "").trim().toLowerCase();
  if (email.length > 160 || !/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(email)) return false;
  // Placeholder / seeded addresses never receive real mail.
  return !/@(example\.(com|org|net)|test\.com|invalid|localhost)$/.test(email);
}

/** Effective daily ceiling: the runtime trickle cap, never above the warm-up cap. */
export function effectiveDailyCap(runtimeCap: number): number {
  const cap = Math.floor(Number(runtimeCap));
  return Math.max(0, Math.min(WARMUP_DAILY_CAP, Number.isFinite(cap) ? cap : WARMUP_DAILY_CAP));
}

export function nicheParam(niche: string | null | undefined): string {
  const raw = (niche ?? "").toLowerCase();
  if (/plumb/.test(raw)) return "plumbing";
  if (/electric/.test(raw)) return "electrical";
  if (/hvac|heat|air/.test(raw)) return "hvac";
  if (/barber/.test(raw)) return "barber";
  if (/auto|mechanic/.test(raw)) return "auto";
  if (/salon|beauty|hair/.test(raw)) return "salon";
  if (/tattoo/.test(raw)) return "tattoo";
  const slug = raw.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30);
  return slug || "plumbing";
}

export function cockpitPreviewUrl(slug: string, niche: string | null | undefined): string {
  const url = new URL(`/t/${encodeURIComponent(slug.trim())}`, COCKPIT_PUBLIC_ORIGIN);
  url.searchParams.set("niche", nicheParam(niche));
  url.searchParams.set("greet", "1");
  return url.toString();
}

/**
 * Locked Axiom hero style for the Replicate image edit. Preserve-first: the real
 * people, vehicle and building stay; only lighting and edge treatment change.
 */
export const HERO_TWIST_MAX = 160;

/**
 * Owner's optional one-line "twist" for the Axiom Upgrade (e.g. "snowy evening, holiday lights").
 * Plain text only: control characters, quotes, backticks and angle brackets become spaces,
 * whitespace collapses, capped at HERO_TWIST_MAX. Returns "" when nothing usable is left.
 */
export function sanitizeHeroTwist(value: unknown): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u001f\u007f"<>`]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, HERO_TWIST_MAX)
    .trim();
}

export function axiomUpgradePrompt(input: { businessName: string; niche?: string | null; twist?: string | null }): string {
  const name = input.businessName.replace(/\s+/g, " ").trim().slice(0, 80) || "the business";
  const trade = nicheParam(input.niche);
  const twist = sanitizeHeroTwist(input.twist);
  return [
    `Re-light this exact photograph of ${name} (${trade}) as a premium twilight hero image.`,
    "Preserve every real person, face, vehicle, building, sign and structure exactly as photographed: same geometry, same proportions, same layout.",
    "Do not add or invent mountains, forests, skylines, extra vehicles, extra people or new buildings. Keep the real background.",
    `Keep the company logo and all lettering sharp, legible and spelled exactly as in the photo.`,
    "Lighting: deep blue twilight sky, warm practical lights on, clean reflections.",
    "Add thin electric cyan (#00ffcc) and solar gold (#FFE500) perimeter edge lighting tracing the vehicle and storefront outlines.",
    "Under any vehicle add a neon underglow with softly illuminated light smoke hugging the ground.",
    ...(twist ? [`Owner's styling note (apply only if it does not break the rules above): ${twist}.`] : []),
    "Photorealistic, high detail, no text overlays, no watermarks.",
  ].join(" ");
}

// ---------------------------------------------------------------------------
// Email
// ---------------------------------------------------------------------------

export type CockpitEmailInput = {
  businessName: string;
  slug: string;
  niche?: string | null;
  /** Absolute https hero (upgraded or niche fallback). Empty renders no image. */
  heroUrl: string;
  unsubscribeUrl: string;
};

export type CockpitEmail = {
  subject: string;
  ctaUrl: string;
  ctaLabel: string;
  text: string;
  html: string;
};

const escHtml = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function displayName(value: string): string {
  return value.replace(/\s+/g, " ").trim().slice(0, 80) || "your shop";
}

export function cockpitEmailSubject(businessName: string): string {
  return `Check out your 24/7 emergency booking preview for ${displayName(businessName)}`;
}

export function renderCockpitEmail(input: CockpitEmailInput): CockpitEmail {
  const name = displayName(input.businessName);
  const subject = cockpitEmailSubject(name);
  const ctaUrl = cockpitPreviewUrl(input.slug, input.niche);
  const ctaLabel = `Check Out Your 24/7 Emergency Booking Preview for ${name}`;
  const opening = `Check out your 24/7 emergency booking preview for ${name}—complete with an upgraded twilight hero showcase of your rig.`;
  const pitch =
    "It answers every call and books jobs around the clock, so the emergency that comes in at 2 AM lands on your calendar instead of a competitor's. Start it for $1 if you like what you see.";
  const address = `${LEGAL_BUSINESS.entity} (DBA ${LEGAL_BUSINESS.dba}), ${LEGAL_BUSINESS.addressLine1}, ${LEGAL_BUSINESS.addressLine2}`;
  const hero = /^https:\/\//i.test(input.heroUrl) ? input.heroUrl : "";
  const unsubscribe = /^https?:\/\//i.test(input.unsubscribeUrl) ? input.unsubscribeUrl : "";

  const text = [
    opening,
    "",
    pitch,
    "",
    `${ctaLabel}: ${ctaUrl}`,
    "",
    "— Eric, Axiom",
    "",
    "---",
    `This is a one-time business message about a preview we built for ${name}. ${address}.`,
    unsubscribe ? `Unsubscribe (one click): ${unsubscribe}` : "Reply \"unsubscribe\" and we will not email you again.",
  ].join("\n");

  const img = hero
    ? `<a href="${escHtml(ctaUrl)}" style="text-decoration:none"><img src="${escHtml(hero)}" width="600" alt="${escHtml(`${name} twilight hero preview`)}" style="display:block;width:100%;max-width:600px;height:auto;border:0;border-radius:14px"></a>`
    : "";
  const html = `<!doctype html><html><body style="margin:0;padding:0;background:#050507">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#050507"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;font-family:Arial,Helvetica,sans-serif;color:#e8edf2">
<tr><td style="font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#00ffcc;padding-bottom:14px">Axiom · 24/7 booking preview</td></tr>
<tr><td style="font-size:17px;line-height:1.55;padding-bottom:18px">${escHtml(opening)}</td></tr>
${img ? `<tr><td style="padding-bottom:18px">${img}</td></tr>` : ""}
<tr><td style="font-size:15px;line-height:1.6;color:#b8c2cc;padding-bottom:22px">${escHtml(pitch)}</td></tr>
<tr><td align="center" style="padding-bottom:26px"><a href="${escHtml(ctaUrl)}" style="display:inline-block;background:#FFE500;color:#050507;font-weight:700;font-size:15px;line-height:1.35;text-decoration:none;padding:14px 22px;border-radius:10px;box-shadow:0 0 0 2px #00ffcc">${escHtml(ctaLabel)}</a></td></tr>
<tr><td style="font-size:14px;color:#e8edf2;padding-bottom:26px">— Eric, Axiom</td></tr>
<tr><td style="border-top:1px solid #1f2630;padding-top:14px;font-size:11px;line-height:1.6;color:#7d8894">This is a one-time business message about a preview we built for ${escHtml(name)}.<br>${escHtml(address)}<br>${
    unsubscribe
      ? `<a href="${escHtml(unsubscribe)}" style="color:#00ffcc">Unsubscribe in one click</a>`
      : "Reply &quot;unsubscribe&quot; and we will not email you again."
  }</td></tr>
</table></td></tr></table></body></html>`;

  return { subject, ctaUrl, ctaLabel, text, html };
}

// ---------------------------------------------------------------------------
// Online photo candidates (Step 2)
// ---------------------------------------------------------------------------

/** og:image / twitter:image / large-looking <img> sources from a lead's website, absolute https only. */
export function extractImageCandidates(html: string, pageUrl: string, max = 8): string[] {
  const found: string[] = [];
  const push = (raw: string | undefined) => {
    if (!raw) return;
    const value = raw.trim().replace(/&amp;/g, "&");
    if (!value || value.startsWith("data:")) return;
    let abs: URL;
    try {
      abs = new URL(value, pageUrl);
    } catch {
      return;
    }
    if (abs.protocol === "http:") abs.protocol = "https:";
    if (abs.protocol !== "https:") return;
    const path = abs.pathname.toLowerCase();
    if (/\.(svg|gif|ico)$/.test(path)) return;
    if (/(logo|icon|sprite|favicon|avatar|badge|pixel|spacer|emoji|loader)/.test(path)) return;
    const href = abs.toString();
    if (!found.includes(href)) found.push(href);
  };
  for (const m of html.matchAll(/<meta[^>]+(?:property|name)=["'](?:og:image(?::url)?|twitter:image)["'][^>]*>/gi)) {
    push(/content=["']([^"']+)["']/i.exec(m[0])?.[1]);
  }
  for (const m of html.matchAll(/<img\b[^>]*>/gi)) {
    const tag = m[0];
    const width = Number(/\bwidth=["']?(\d+)/i.exec(tag)?.[1] ?? 0);
    if (width && width < 300) continue;
    const srcset = /\bsrcset=["']([^"']+)["']/i.exec(tag)?.[1];
    const largest = srcset?.split(",").map((part) => part.trim().split(/\s+/)[0]).filter(Boolean).pop();
    push(largest || /\b(?:data-src|src)=["']([^"']+)["']/i.exec(tag)?.[1]);
    if (found.length >= max) break;
  }
  return found.slice(0, max);
}

/** Only public web hosts: blocks localhost, private ranges and bare IPs for server-side fetches. */
export function isPublicWebUrl(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return false;
  const host = url.hostname.toLowerCase();
  if (!host.includes(".") || host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) return false;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(":")) return false;
  return true;
}

export function normalizeWebsite(value: string | null | undefined): string {
  const raw = (value ?? "").trim();
  if (!raw) return "";
  const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  return isPublicWebUrl(withScheme) ? withScheme : "";
}

// ---------------------------------------------------------------------------
// SMS hard block
// ---------------------------------------------------------------------------

export function phoneTail(value: string | null | undefined): string {
  const digits = (value ?? "").replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : "";
}

/** Automated SMS only with a live (unrevoked) opt-in on file for that number. */
export function smsAllowed(optIn: { revokedAt?: string | null } | null | undefined): boolean {
  return Boolean(optIn) && !optIn?.revokedAt;
}

// ---------------------------------------------------------------------------
// Executive Status Summary
// ---------------------------------------------------------------------------

export type CockpitStats = {
  live: boolean;
  sentToday: number;
  dailyCap: number;
  emailsSent7d: number;
  previewsOpened7d: number;
  trialsStarted7d: number;
  batchToday: number;
  heroesReady: number;
  approvedWaiting: number;
  queuedPending: number;
};

export function nextRecommendedAction(stats: CockpitStats): string {
  if (stats.sentToday >= stats.dailyCap) return `Today's ${stats.dailyCap} warm-up emails are out. Check replies and previews; load tomorrow's batch in the morning.`;
  if (stats.queuedPending > 0) return `${stats.queuedPending} email${stats.queuedPending === 1 ? " is" : "s are"} queued and trickling out. Leave the desk open or check back later.`;
  if (stats.batchToday === 0) return "Step 1: load today's warm-up batch (start with 10).";
  if (stats.heroesReady < stats.batchToday) return `Step 2: upgrade heroes — ${stats.batchToday - stats.heroesReady} lead${stats.batchToday - stats.heroesReady === 1 ? "" : "s"} still need a photo.`;
  if (stats.approvedWaiting === 0) return "Step 3: preview each email and approve the ones you like.";
  if (!stats.live) return `Step 4: ${stats.approvedWaiting} approved. Flip to Live, Load Trickle, then press LIVE TO FIRE.`;
  return `Step 4: ${stats.approvedWaiting} approved and Live is armed. Load Trickle, then press LIVE TO FIRE.`;
}

export function executiveHeadline(stats: CockpitStats): string {
  const mode = stats.live ? "Live" : "Simulation (nothing reaches real inboxes)";
  return `${stats.sentToday} / ${stats.dailyCap} sent today · mode: ${mode}. Last 7 days: ${stats.emailsSent7d} emails, ${stats.previewsOpened7d} previews opened, ${stats.trialsStarted7d} $1 trials.`;
}

// ---------------------------------------------------------------------------
// Approval-gated content drafts
// ---------------------------------------------------------------------------

export type ContentDraftSeed = { title: string; body: string; channel: "linkedin" | "facebook" | "email" };

const DRAFT_LIBRARY: ContentDraftSeed[] = [
  {
    title: "The 2 AM call you never saw",
    channel: "facebook",
    body: "Most emergency jobs are booked by whoever answers first. If your phone goes to voicemail after hours, that job is already gone. Axiom answers 24/7, books the slot and texts you the address. $1 to try it for 14 days.",
  },
  {
    title: "One missed job pays for a year",
    channel: "linkedin",
    body: "Contractors lose an average of several jobs a month to missed calls. One recovered water-heater job covers months of Axiom at $150/mo. Your storefront, booking and call answering are live in about a minute.",
  },
  {
    title: "Your truck is your best ad",
    channel: "facebook",
    body: "We turn a photo of your truck or shop into a twilight hero image for your own booking storefront: your real rig, your real logo, nothing invented. Customers see it, tap Book, and you get a text.",
  },
  {
    title: "Stop paying per lead",
    channel: "linkedin",
    body: "Lead marketplaces sell the same homeowner to five contractors. A booking storefront in your own name sends the job to you alone. Flat $150/mo, or $1,500 once for lifetime. No per-lead fees.",
  },
  {
    title: "What a $1 trial actually includes",
    channel: "email",
    body: "For $1 you get 14 days of the full system: live storefront and link, 24/7 AI call answering and slot booking, and alerts to your cell. Cancel in one click from Admin Billing.",
  },
];

/** 3–5 drafts to stage, skipping titles already in the queue. Never auto-approved. */
export function pickContentDrafts(existingTitles: string[], pendingCount: number, target = 5): ContentDraftSeed[] {
  const room = Math.max(0, Math.min(5, target) - Math.max(0, pendingCount));
  const taken = new Set(existingTitles.map((t) => t.trim().toLowerCase()));
  return DRAFT_LIBRARY.filter((draft) => !taken.has(draft.title.toLowerCase())).slice(0, room);
}

export type ContentDraftAction = "publish" | "reject";

export function parseContentDraftAction(value: unknown): ContentDraftAction | null {
  return value === "publish" || value === "reject" ? value : null;
}
