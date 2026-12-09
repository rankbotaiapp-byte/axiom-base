import { normalizeLandingCriticalTrade } from "./landing-critical-offer";

/** Per-niche ambient tokens for `/` landing carousel + parent chrome sync. */

export type LandingNicheAuraKey =
  | "plumbing"
  | "electrical"
  | "hvac"
  | "barber"
  | "tattoo"
  | "auto_repair"
  | "fishing_guide"
  | "hunting_guide"
  | "beauty_salon";

export type LandingNicheAura = {
  glow: string;
  accent: string;
  wash: string;
  spotX: string;
  spotY: string;
};

export const LANDING_NICHE_AURA: Record<LandingNicheAuraKey, LandingNicheAura> = {
  plumbing: {
    glow: "#ff7a00",
    accent: "#ff7a00",
    wash: "rgba(255, 122, 0, 0.16)",
    spotX: "46%",
    spotY: "28%",
  },
  electrical: {
    glow: "#00ffcc",
    accent: "#00ffcc",
    wash: "rgba(0, 255, 204, 0.14)",
    spotX: "54%",
    spotY: "26%",
  },
  hvac: {
    glow: "#3ff2ff",
    accent: "#3ff2ff",
    wash: "rgba(63, 242, 255, 0.14)",
    spotX: "50%",
    spotY: "30%",
  },
  barber: {
    glow: "#FFE500",
    accent: "#FFE500",
    wash: "rgba(255, 229, 0, 0.13)",
    spotX: "44%",
    spotY: "32%",
  },
  tattoo: {
    glow: "#ff2d55",
    accent: "#ff2d55",
    wash: "rgba(255, 45, 85, 0.13)",
    spotX: "42%",
    spotY: "34%",
  },
  auto_repair: {
    glow: "#ff7a1a",
    accent: "#ff7a1a",
    wash: "rgba(255, 122, 26, 0.15)",
    spotX: "48%",
    spotY: "30%",
  },
  fishing_guide: {
    glow: "#34d399",
    accent: "#34d399",
    wash: "rgba(52, 211, 153, 0.14)",
    spotX: "52%",
    spotY: "28%",
  },
  hunting_guide: {
    glow: "#00f2fe",
    accent: "#00f2fe",
    wash: "rgba(0, 242, 254, 0.13)",
    spotX: "38%",
    spotY: "26%",
  },
  beauty_salon: {
    glow: "#ff3d9a",
    accent: "#ff3d9a",
    wash: "rgba(255, 61, 154, 0.16)",
    spotX: "50%",
    spotY: "32%",
  },
};

export type LandingPhoneFrameStyle = "s26_ultra" | "iphone";

const LANDING_PHONE_FRAME_STYLES = new Set<LandingPhoneFrameStyle>(["s26_ultra", "iphone"]);

/** Flagship bezel preset for landing carousel (`?phoneFrame=s26_ultra|iphone`). */
export function resolveLandingPhoneFrameStyle(
  raw: string | null | undefined,
): LandingPhoneFrameStyle {
  const value = String(raw ?? "")
    .trim()
    .toLowerCase() as LandingPhoneFrameStyle;
  return LANDING_PHONE_FRAME_STYLES.has(value) ? value : "s26_ultra";
}

export type LandingNicheAuraMessage = {
  type: "axiom:landing-niche";
  niche: LandingNicheAuraKey;
} & LandingNicheAura;

export function isLandingNicheAuraMessage(data: unknown): data is LandingNicheAuraMessage {
  if (!data || typeof data !== "object") return false;
  const row = data as Record<string, unknown>;
  return row.type === "axiom:landing-niche" && typeof row.niche === "string" && typeof row.glow === "string";
}

/** Canonical `?niche=` aura key from outreach trade labels and aliases (`hunting` → `hunting_guide`). */
export function resolveLandingNicheAuraKey(raw: string | null | undefined): LandingNicheAuraKey {
  return normalizeLandingCriticalTrade(raw);
}

export type LandingScrollMessage = {
  type: "axiom:landing-scroll";
  scrollY: number;
};

export function isLandingScrollMessage(data: unknown): data is LandingScrollMessage {
  if (!data || typeof data !== "object") return false;
  const row = data as Record<string, unknown>;
  return row.type === "axiom:landing-scroll" && typeof row.scrollY === "number";
}

export type LandingOpenAskMessage = {
  type: "axiom:open-ask-demo";
};

export function isLandingOpenAskMessage(data: unknown): data is LandingOpenAskMessage {
  if (!data || typeof data !== "object") return false;
  return (data as Record<string, unknown>).type === "axiom:open-ask-demo";
}