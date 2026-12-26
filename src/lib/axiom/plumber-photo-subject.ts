/**
 * Pre-Replicate photo-subject gate for plumber enrichment. A photo that already passed
 * the sharp quality gate is only upgraded when it shows the business's own truck,
 * storefront, team or jobsite. Obvious stock is caught from the URL for free; the
 * rest is classified by a vision model. Pure rules + orchestration only (node:test);
 * the vision call and Replicate upgrade are injected by the server module.
 */
import type { EnrichmentStatus, HeroMode } from "./plumber-enrichment";

export const PHOTO_SUBJECTS = ["truck", "storefront", "team", "jobsite", "stock"] as const;
export type PhotoSubject = (typeof PHOTO_SUBJECTS)[number];

/** Upper bound on one vision call; a slower answer counts as a vision error. */
export const VISION_TIMEOUT_MS = 20_000;

export type PhotoSource = "dataset" | "website" | "places";
/** How the subject was decided: free URL heuristic, paid vision call, or not checked (dry run). */
export type SubjectSource = "url" | "vision" | "dry_run" | "";

// ---------------------------------------------------------------------------
// URL / filename stock heuristic
// ---------------------------------------------------------------------------

const STOCK_HOSTS = [
  "shutterstock.com", "istockphoto.com", "gettyimages.com", "stock.adobe.com", "adobestock.com",
  "depositphotos.com", "dreamstime.com", "123rf.com", "alamy.com", "bigstockphoto.com",
  "unsplash.com", "pexels.com", "pixabay.com", "freepik.com", "envato.com", "canva.com",
  "stocksy.com", "vecteezy.com", "pond5.com",
];

const STOCK_AGENCY_IN_PATH =
  /(shutterstock|istock|gettyimages|getty[-_]images|depositphotos|dreamstime|adobestock|adobe[-_]stock|123rf|alamy|bigstock|freepik|pexels|unsplash|pixabay|envato|stocksy|vecteezy)/;
const STOCK_MARKER_IN_PATH = /(^|[^a-z])(stock|watermark|watermarked)([^a-z]|$)/;

/** Trade words that, alone, say nothing about which business is pictured. */
const TRADE_WORDS = new Set([
  "plumbing", "plumber", "plumbers", "drain", "drains", "pipe", "pipes", "water", "heater", "heaters",
  "sewer", "leak", "leaks", "toilet", "faucet", "sink", "tankless", "gas", "line", "lines",
]);
/** Layout / generic words a theme or template uses for placeholder art. */
const FILLER_WORDS = new Set([
  "hero", "banner", "bg", "background", "header", "slide", "slider", "cover", "main", "home", "homepage",
  "default", "placeholder", "sample", "generic", "template", "image", "img", "photo", "pic", "picture",
  "services", "service", "repair", "repairs", "cleaning", "installation", "install", "replacement",
  "emergency", "residential", "commercial", "kitchen", "bathroom", "and", "the", "of", "scaled", "min",
]);
const CAMERA_FILENAME = /^(img|dsc|dscn|dscf|pxl|mvimg|photo)[-_]?\d{3,}/;

function filenameOf(pathname: string): string {
  const last = pathname.split("/").filter(Boolean).pop() ?? "";
  return last.replace(/\.[a-z0-9]{2,5}$/, "");
}

/**
 * Cheap pre-vision check. Returns why a URL is obviously stock, or null when the
 * vision model should decide: stock agency hosts, agency names or stock/watermark
 * markers in the path, or a filename made only of generic trade/layout words
 * (`hero-plumbing.webp`, `plumber-banner-1920x1080.jpg`).
 */
export function stockUrlPenalty(rawUrl: string): string | null {
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const stockHost = STOCK_HOSTS.find((h) => host === h || host.endsWith(`.${h}`));
  if (stockHost) return `stock agency host ${stockHost}`;

  let path = url.pathname.toLowerCase();
  try {
    path = decodeURIComponent(path);
  } catch {
    // keep the raw path
  }
  const agency = path.match(STOCK_AGENCY_IN_PATH);
  if (agency) return `stock agency "${agency[1]}" in filename`;
  const marker = path.match(STOCK_MARKER_IN_PATH);
  if (marker) return `"${marker[2]}" marker in path`;

  const name = filenameOf(path);
  if (!name || CAMERA_FILENAME.test(name)) return null;
  const words = name
    .split(/[^a-z0-9]+/)
    .filter((t) => t && !/^\d+$/.test(t) && !/^\d+(w|px)$/.test(t) && !/^\d+x\d+$/.test(t) && !/^[ev]\d+$/.test(t));
  if (!words.length || !words.some((w) => TRADE_WORDS.has(w))) return null;
  if (words.every((w) => TRADE_WORDS.has(w) || FILLER_WORDS.has(w))) return `generic filename "${name}"`;
  return null;
}

// ---------------------------------------------------------------------------
// Vision answer parsing
// ---------------------------------------------------------------------------

const SUBJECT_ALIASES: Record<string, PhotoSubject> = {
  van: "truck",
  vehicle: "truck",
  fleet: "truck",
  shop: "storefront",
  building: "storefront",
  office: "storefront",
  crew: "team",
  staff: "team",
  people: "team",
  job: "jobsite",
  worksite: "jobsite",
  work: "jobsite",
  install: "jobsite",
  generic: "stock",
  ai: "stock",
  logo: "stock",
  graphic: "stock",
};

export function parsePhotoSubject(raw: unknown): PhotoSubject | null {
  const value = String(raw ?? "").trim().toLowerCase().replace(/[^a-z]/g, "");
  if ((PHOTO_SUBJECTS as readonly string[]).includes(value)) return value as PhotoSubject;
  return SUBJECT_ALIASES[value] ?? null;
}

export type SubjectClassification = { subject: PhotoSubject; reason: string };

export function photoSubjectPrompt(businessName: string): string {
  return [
    `Classify this photo found online for the plumbing business "${businessName.slice(0, 120)}".`,
    "Pick exactly one subject:",
    "- truck: this company's own service truck or van is the main subject",
    "- storefront: this company's own building, shop front or signage",
    "- team: real staff or crew of this business, posing or working",
    "- jobsite: real work in progress or finished work photographed on site (pipes, water heaters, trenches, installs)",
    "- stock: stock or AI-generated imagery, watermarks, models in staged poses, clip art, logos, text banners,",
    "  or anything that is not clearly this business's own real photo",
    "When unsure, answer stock. Reply with the subject and a reason of at most 12 words.",
  ].join("\n");
}

// ---------------------------------------------------------------------------
// Orchestration
// ---------------------------------------------------------------------------

export class VisionTimeoutError extends Error {
  constructor(ms: number) {
    super(`timed out after ${Math.round(ms / 1000)}s`);
  }
}

async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new VisionTimeoutError(ms)), ms);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

function errorText(err: unknown): string {
  return (err instanceof Error ? err.message : String(err || "unknown error")).replace(/\s+/g, " ").slice(0, 200);
}

export type CandidatePhoto = { url: string; source: PhotoSource };

export type EnrichmentOutcome = {
  status: EnrichmentStatus;
  heroMode: HeroMode;
  photoSource: PhotoSource | "";
  sourceImageUrl: string;
  upgradedHeroUrl: string;
  photoSubject: PhotoSubject | null;
  subjectSource: SubjectSource;
  detail: string;
};

export type EnrichmentSteps<P extends CandidatePhoto> = {
  /** Paid vision call. Never invoked for URL-heuristic stock hits or dry runs. */
  classify: (photo: P) => Promise<SubjectClassification>;
  /** Replicate upgrade + storage. Only invoked for a non-stock vision verdict. */
  upgrade: (photo: P) => Promise<{ sourceImageUrl: string; upgradedHeroUrl: string }>;
};

export type EnrichmentInput<P extends CandidatePhoto> = {
  /** First candidate that passed the sharp gate and the URL heuristic, or null. */
  photo: P | null;
  /** Why no photo was picked (when `photo` is null). */
  noPhotoReason: string;
  /** A candidate skipped (not downloaded) by the URL heuristic, reported when nothing else was usable. */
  stockSkipped?: { url: string; source: PhotoSource; reason: string } | null;
  dryRun: boolean;
  visionTimeoutMs?: number;
};

/**
 * Decide one lead's hero. Order: URL stock heuristic → (dry run stops here) → vision
 * classification with a timeout → Replicate upgrade. Stock, vision errors and timeouts
 * fall back to the default plumber hero without touching Replicate.
 */
export async function runPhotoEnrichment<P extends CandidatePhoto>(
  input: EnrichmentInput<P>,
  steps: EnrichmentSteps<P>,
): Promise<EnrichmentOutcome> {
  const fallback: EnrichmentOutcome = {
    status: "fallback",
    heroMode: "default",
    photoSource: "",
    sourceImageUrl: "",
    upgradedHeroUrl: "",
    photoSubject: null,
    subjectSource: "",
    detail: "",
  };
  const { photo, dryRun } = input;

  if (!photo) {
    const skipped = input.stockSkipped;
    if (skipped) {
      return {
        ...fallback,
        photoSource: skipped.source,
        sourceImageUrl: skipped.url,
        photoSubject: "stock",
        subjectSource: "url",
        detail: `stock photo (URL heuristic: ${skipped.reason}); no other usable photo`,
      };
    }
    return { ...fallback, detail: input.noPhotoReason || "no usable photo found" };
  }

  const picked = { ...fallback, photoSource: photo.source, sourceImageUrl: photo.url };
  const penalty = stockUrlPenalty(photo.url);
  if (penalty) {
    return { ...picked, photoSubject: "stock", subjectSource: "url", detail: `stock photo (URL heuristic: ${penalty})` };
  }

  if (dryRun) {
    return {
      ...picked,
      status: "enriched",
      heroMode: "custom",
      subjectSource: "dry_run",
      detail: "dry run: passed quality and stock-URL checks; vision classification and upgrade skipped",
    };
  }

  let verdict: SubjectClassification;
  try {
    verdict = await withTimeout(steps.classify(photo), input.visionTimeoutMs ?? VISION_TIMEOUT_MS);
  } catch (err) {
    return { ...picked, status: "failed", subjectSource: "vision", detail: `vision check failed: ${errorText(err)}` };
  }
  const why = verdict.reason.trim().slice(0, 120);
  if (verdict.subject === "stock") {
    return { ...picked, photoSubject: "stock", subjectSource: "vision", detail: `stock photo (vision${why ? `: ${why}` : ""})` };
  }

  const classified = { ...picked, photoSubject: verdict.subject, subjectSource: "vision" as const };
  try {
    const upgraded = await steps.upgrade(photo);
    return {
      ...classified,
      status: "enriched",
      heroMode: "custom",
      sourceImageUrl: upgraded.sourceImageUrl,
      upgradedHeroUrl: upgraded.upgradedHeroUrl,
      detail: `upgraded ${verdict.subject} photo from ${photo.source}${why ? ` (vision: ${why})` : ""}`,
    };
  } catch (err) {
    return { ...classified, status: "failed", detail: `upgrade failed: ${errorText(err)}` };
  }
}
