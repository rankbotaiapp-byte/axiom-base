/**
 * Canonical default Axiom hero loops + sign/van overlay presets per niche.
 * Path A leads (no web images / no storefront) bind here on backfill.
 */

import { defaultNicheFilm } from "@/config/catalog";
import { outreachNicheHero } from "./outreach-niche-batch";
import { classifyGuideServiceBucket } from "./guide-service-classify";
import { nicheForLead } from "./directory";
import {
  clampInlayBusinessName,
  clampInlayPhone,
  formatInlayVanCallout,
  inlayOverflowStyle,
} from "./hero-inlay-copy";

export type NicheSignOverlay = {
  top: string;
  left: string;
  width: string;
  height?: string;
  fontScale: string;
  /** CSS transform for angled cabinet nameplates (e.g. switchgear header). */
  skew?: string;
  color?: string;
};

export type NicheOverlayPreset = {
  /** CSS-style overlay on the hero preview (billboard / sign / nameplate). */
  sign: NicheSignOverlay;
  /** Van door / truck panel phone + name block. */
  van: { bottom: string; left: string; width: string; showPhone: boolean };
};

export const ELECTRICAL_DEFAULT_POSTER = "/media/electrical-default-hero.jpg";
export const ELECTRICAL_DEFAULT_LOOP = "/media/electrical-hero-animation.mp4";

/** Legacy van / short loop (fallback when primary animation fails to load). */
export const HVAC_LEGACY_POSTER = "/media/hvac-default-hero.jpg";
export const HVAC_LEGACY_LOOP = "/media/hvac-hero-animation.mp4";

export const HVAC_DEFAULT_POSTER = "/media/hvac-default-hero-anmation.png";
export const HVAC_DEFAULT_LOOP = "/media/hvac-default-hero-anmation.mp4";
export const HVAC_DEFAULT_FOCAL = "55% center";

export const AUTO_REPAIR_DEFAULT_POSTER = "/media/auto-mechanic-default-hero.jpg";
export const AUTO_REPAIR_DEFAULT_LOOP = "/media/auto-mechanic-default-hero.mp4";

export const FISHING_GUIDE_DEFAULT_POSTER = "/media/fishing-default-hero.jpg";
export const FISHING_GUIDE_DEFAULT_LOOP = "/media/fishing-default-hero.mp4";

export const HUNTING_GUIDE_DEFAULT_POSTER = "/media/hunting-guide-default.jpg";
export const HUNTING_GUIDE_DEFAULT_LOOP = "/media/hunting-guide-default.mp4";

/** Generic outdoor guide (trade_type `guide` without explicit fishing/hunting copy). MP4-only until a poster is generated. */
export const GENERIC_GUIDE_FALLBACK_LOOP = "/media/guide-fallback-hero-animation.mp4";
export const GENERIC_GUIDE_FALLBACK_POSTER = "";

/** Legacy gold / short barber loops (fallback when primary animation fails). */
export const BARBER_LEGACY_POSTER = "/media/barber-default-hero.jpg";
export const BARBER_LEGACY_LOOP = "/media/barber-default.mp4";

export const BARBER_DEFAULT_POSTER = "/media/barber-default-hero-animation.png";
export const BARBER_DEFAULT_LOOP = "/media/barber-default-hero-animation.mp4";
export const BARBER_DEFAULT_FOCAL = "center center";

/** Legacy tattoo stock (still treated as Axiom default in lead routing). */
export const TATTOO_LEGACY_POSTER = "/media/tattoo-default-hero.jpg";
export const TATTOO_LEGACY_LOOP = "/media/tattoo-default.mp4";
export const TATTOO_DEFAULT_POSTER = "/media/tattoo-shop-default-hero.png";
export const TATTOO_DEFAULT_LOOP = "/media/tattoo-shop-default-hero.mp4";

export const BEAUTY_SALON_DEFAULT_POSTER = "/media/beauty-salon-default-hero-image.png";
export const BEAUTY_SALON_DEFAULT_LOOP = "/media/beauty-salon-default-hero.mp4";

/** Sign overlays sync to `HvacHero` video `currentTime` (poster-only = lit immediately). */
export const HVAC_OVERLAY_ILLUMINATE_SEC = 7.8;
export const HVAC_OVERLAY_DIM_MAX_SEC = 7.5;

const HVAC_BILLBOARD_SIGN: NicheSignOverlay = {
  top: "4.5%",
  left: "14.5%",
  width: "21.5%",
  height: "18%",
  fontScale: "clamp(7px, 1.25vw, 13px)",
  skew: "perspective(480px) rotateX(4deg) skewX(-1.5deg)",
  color: "#050507",
};

const HVAC_VAN_PANEL_SIGN: NicheSignOverlay = {
  top: "50.2%",
  left: "87.3%",
  width: "7.8%",
  height: "7.5%",
  fontScale: "clamp(5px, 0.62vw, 8px)",
  skew: "perspective(420px) rotateY(-12deg) rotateX(2deg)",
  color: "#050507",
};

const ELECTRICAL_NAMEPLATE_SIGN: NicheSignOverlay = {
  top: "13.5%",
  left: "25.5%",
  width: "14.5%",
  height: "9.5%",
  fontScale: "clamp(6px, 0.92vw, 10px)",
  skew: "perspective(520px) rotateY(-7deg) rotateX(5deg) skewX(-2.5deg)",
  color: "#050507",
};

const AUTO_REPAIR_SHOP_SIGN: NicheSignOverlay = {
  top: "6.5%",
  left: "22.0%",
  width: "24.8%",
  height: "19.5%",
  fontScale: "clamp(7px, 1.15vw, 13px)",
  skew: "perspective(480px) rotateY(-9deg) rotateX(4deg) skewX(-2deg)",
  color: "#050507",
};

const FISHING_GUIDE_HULL_SIGN: NicheSignOverlay = {
  top: "14.5%",
  left: "78.2%",
  width: "19.5%",
  height: "11.5%",
  fontScale: "clamp(5px, 0.95vw, 11px)",
  skew: "perspective(700px) rotateY(-14deg) rotateZ(-4.5deg) skewY(-2deg)",
  color: "#f8fafc",
};

const HUNTING_GUIDE_CANOPY_SIGN: NicheSignOverlay = {
  top: "6.5%",
  left: "4.5%",
  width: "30.0%",
  height: "16.0%",
  fontScale: "clamp(6px, 1.05vw, 12px)",
  color: "#f8fafc",
};

/** Upper negative-space callout on the generic outdoor guide loop. */
const GENERIC_GUIDE_UPPER_SIGN: NicheSignOverlay = {
  top: "5.5%",
  left: "6%",
  width: "88%",
  height: "20%",
  fontScale: "clamp(9px, 1.35vw, 16px)",
  color: "#f8fafc",
};

const BARBER_CLIPPER_PLAQUE_SIGN: NicheSignOverlay = {
  top: "29.5%",
  left: "31.5%",
  width: "15.0%",
  height: "31.5%",
  fontScale: "clamp(4px, 0.72vw, 9px)",
  skew: "rotate(55deg)",
  color: "#050507",
};

const TATTOO_MAT_PLAQUE_SIGN: NicheSignOverlay = {
  top: "76.0%",
  left: "4.5%",
  width: "34.0%",
  height: "15.5%",
  fontScale: "clamp(6px, 1vw, 12px)",
  color: "#f8fafc",
};

export type NicheDefaultHeroConfig = {
  nicheKey: string;
  label: string;
  videoUrl: string;
  posterUrl: string;
  /** Plumbing uses the lights-on film with homography inlays in the static demo. */
  plumbingNightDemo: boolean;
  overlay: NicheOverlayPreset;
};

const FISHING_GUIDE_HERO_PRESET: Partial<NicheDefaultHeroConfig> = {
  videoUrl: FISHING_GUIDE_DEFAULT_LOOP,
  posterUrl: FISHING_GUIDE_DEFAULT_POSTER,
  plumbingNightDemo: false,
  overlay: {
    sign: FISHING_GUIDE_HULL_SIGN,
    van: { bottom: "0", left: "0", width: "0", showPhone: false },
  },
};

const HUNTING_GUIDE_HERO_PRESET: Partial<NicheDefaultHeroConfig> = {
  videoUrl: HUNTING_GUIDE_DEFAULT_LOOP,
  posterUrl: HUNTING_GUIDE_DEFAULT_POSTER,
  plumbingNightDemo: false,
  overlay: {
    sign: HUNTING_GUIDE_CANOPY_SIGN,
    van: { bottom: "0", left: "0", width: "0", showPhone: false },
  },
};

const GENERIC_GUIDE_FALLBACK_PRESET: Partial<NicheDefaultHeroConfig> = {
  nicheKey: "generic_guide",
  label: "Outdoor guide services",
  videoUrl: GENERIC_GUIDE_FALLBACK_LOOP,
  posterUrl: GENERIC_GUIDE_FALLBACK_POSTER,
  plumbingNightDemo: false,
  overlay: {
    sign: GENERIC_GUIDE_UPPER_SIGN,
    van: { bottom: "0", left: "0", width: "0", showPhone: false },
  },
};

const BARBER_HERO_PRESET: Partial<NicheDefaultHeroConfig> = {
  videoUrl: BARBER_DEFAULT_LOOP,
  posterUrl: BARBER_DEFAULT_POSTER,
  plumbingNightDemo: false,
  overlay: {
    sign: BARBER_CLIPPER_PLAQUE_SIGN,
    van: { bottom: "0", left: "0", width: "0", showPhone: false },
  },
};

const TATTOO_HERO_PRESET: Partial<NicheDefaultHeroConfig> = {
  videoUrl: TATTOO_DEFAULT_LOOP,
  posterUrl: TATTOO_DEFAULT_POSTER,
  plumbingNightDemo: false,
  overlay: {
    sign: TATTOO_MAT_PLAQUE_SIGN,
    van: { bottom: "0", left: "0", width: "0", showPhone: false },
  },
};

const BEAUTY_SALON_HERO_PRESET: Partial<NicheDefaultHeroConfig> = {
  videoUrl: BEAUTY_SALON_DEFAULT_LOOP,
  posterUrl: BEAUTY_SALON_DEFAULT_POSTER,
  plumbingNightDemo: false,
  overlay: {
    sign: { top: "0", left: "0", width: "0", fontScale: "1px" },
    van: { bottom: "0", left: "0", width: "0", showPhone: false },
  },
};

const GLOBAL_FALLBACK: NicheDefaultHeroConfig = {
  nicheKey: "plumbing",
  label: "Emergency plumbing",
  videoUrl: "/media/axio-plumber-hero.mp4",
  posterUrl: "/media/axio-plumber-hero.jpg",
  plumbingNightDemo: true,
  overlay: {
    sign: { top: "18%", left: "8%", width: "52%", fontScale: "clamp(10px, 3.2vw, 18px)" },
    van: { bottom: "22%", left: "6%", width: "48%", showPhone: true },
  },
};

const PRESETS: Record<string, Partial<NicheDefaultHeroConfig>> = {
  plumbing: {
    videoUrl: "/media/axio-plumber-hero.mp4",
    posterUrl: "/media/axio-plumber-hero.jpg",
    plumbingNightDemo: true,
  },
  electrical: {
    videoUrl: ELECTRICAL_DEFAULT_LOOP,
    posterUrl: ELECTRICAL_DEFAULT_POSTER,
    plumbingNightDemo: false,
    overlay: {
      sign: ELECTRICAL_NAMEPLATE_SIGN,
      van: { bottom: "0", left: "0", width: "0", showPhone: false },
    },
  },
  electrician: {
    videoUrl: ELECTRICAL_DEFAULT_LOOP,
    posterUrl: ELECTRICAL_DEFAULT_POSTER,
    plumbingNightDemo: false,
    overlay: {
      sign: ELECTRICAL_NAMEPLATE_SIGN,
      van: { bottom: "0", left: "0", width: "0", showPhone: false },
    },
  },
  hvac: {
    videoUrl: HVAC_DEFAULT_LOOP,
    posterUrl: HVAC_DEFAULT_POSTER,
    plumbingNightDemo: false,
    overlay: {
      sign: HVAC_BILLBOARD_SIGN,
      van: { bottom: "0", left: "0", width: "0", showPhone: false },
    },
  },
  barber: BARBER_HERO_PRESET,
  barbershop: BARBER_HERO_PRESET,
  barber_shop: BARBER_HERO_PRESET,
  mens_grooming: BARBER_HERO_PRESET,
  tattoo: TATTOO_HERO_PRESET,
  tattoo_shop: TATTOO_HERO_PRESET,
  tattoo_studio: TATTOO_HERO_PRESET,
  tattoo_parlor: TATTOO_HERO_PRESET,
  ink_studio: TATTOO_HERO_PRESET,
  beauty_salon: BEAUTY_SALON_HERO_PRESET,
  hair_salon: BEAUTY_SALON_HERO_PRESET,
  auto: {
    videoUrl: AUTO_REPAIR_DEFAULT_LOOP,
    posterUrl: AUTO_REPAIR_DEFAULT_POSTER,
    plumbingNightDemo: false,
    overlay: {
      sign: AUTO_REPAIR_SHOP_SIGN,
      van: { bottom: "0", left: "0", width: "0", showPhone: false },
    },
  },
  auto_repair: {
    videoUrl: AUTO_REPAIR_DEFAULT_LOOP,
    posterUrl: AUTO_REPAIR_DEFAULT_POSTER,
    plumbingNightDemo: false,
    overlay: {
      sign: AUTO_REPAIR_SHOP_SIGN,
      van: { bottom: "0", left: "0", width: "0", showPhone: false },
    },
  },
  mechanic: {
    videoUrl: AUTO_REPAIR_DEFAULT_LOOP,
    posterUrl: AUTO_REPAIR_DEFAULT_POSTER,
    plumbingNightDemo: false,
    overlay: {
      sign: AUTO_REPAIR_SHOP_SIGN,
      van: { bottom: "0", left: "0", width: "0", showPhone: false },
    },
  },
  fishing_guide: FISHING_GUIDE_HERO_PRESET,
  fishing: FISHING_GUIDE_HERO_PRESET,
  fishing_charter: FISHING_GUIDE_HERO_PRESET,
  guided_fishing: FISHING_GUIDE_HERO_PRESET,
  hunting_guide: HUNTING_GUIDE_HERO_PRESET,
  hunting: HUNTING_GUIDE_HERO_PRESET,
  hunting_outfitter: HUNTING_GUIDE_HERO_PRESET,
  guided_hunting: HUNTING_GUIDE_HERO_PRESET,
  archery_guide: HUNTING_GUIDE_HERO_PRESET,
};

function normalizeNicheKey(raw: string | null | undefined): string {
  const id = nicheForLead(String(raw ?? "").trim());
  return id.replace(/-/g, "_");
}

export type NicheHeroLeadHint = {
  businessName?: string | null;
  niche?: string | null;
  tradeLabel?: string | null;
};

/** Resolve the default loop + overlay for a dataset row's niche / trade_type. */
export function nicheDefaultHeroConfig(
  tradeType: string,
  tradeLabel = "",
  hint: NicheHeroLeadHint = {},
): NicheDefaultHeroConfig {
  const guideBucket = classifyGuideServiceBucket({
    tradeType,
    tradeLabel: tradeLabel || hint.tradeLabel,
    businessName: hint.businessName,
    niche: hint.niche,
  });
  if (guideBucket === "generic_guide") {
    return { ...GLOBAL_FALLBACK, ...GENERIC_GUIDE_FALLBACK_PRESET } as NicheDefaultHeroConfig;
  }
  if (guideBucket === "fishing") {
    return { ...GLOBAL_FALLBACK, ...FISHING_GUIDE_HERO_PRESET, nicheKey: "fishing_guide" } as NicheDefaultHeroConfig;
  }
  if (guideBucket === "hunting") {
    return { ...GLOBAL_FALLBACK, ...HUNTING_GUIDE_HERO_PRESET, nicheKey: "hunting_guide" } as NicheDefaultHeroConfig;
  }

  const key = normalizeNicheKey(tradeType || tradeLabel);
  const patch = PRESETS[key] ?? PRESETS[tradeType.trim().toLowerCase()];
  const videoUrl =
    patch?.videoUrl ||
    outreachNicheHero(tradeType, tradeLabel) ||
    defaultNicheFilm(tradeType) ||
    GLOBAL_FALLBACK.videoUrl;
  let posterUrl =
    patch?.posterUrl ||
    videoUrl.replace(/\.mp4(\?|$)/i, ".jpg").replace(/\.webm(\?|$)/i, ".jpg") ||
    GLOBAL_FALLBACK.posterUrl;
  if (
    (key === "electrical" || key === "electrician") &&
    videoUrl === ELECTRICAL_DEFAULT_LOOP
  ) {
    posterUrl = ELECTRICAL_DEFAULT_POSTER;
  }
  if (key === "hvac") {
    if (videoUrl === HVAC_DEFAULT_LOOP) posterUrl = HVAC_DEFAULT_POSTER;
    else if (videoUrl === HVAC_LEGACY_LOOP) posterUrl = HVAC_LEGACY_POSTER;
  }
  if (
    (key === "auto" || key === "auto_repair" || key === "mechanic") &&
    videoUrl === AUTO_REPAIR_DEFAULT_LOOP
  ) {
    posterUrl = AUTO_REPAIR_DEFAULT_POSTER;
  }
  if (
    (key === "fishing_guide" ||
      key === "fishing" ||
      key === "fishing_charter" ||
      key === "guided_fishing") &&
    videoUrl === FISHING_GUIDE_DEFAULT_LOOP
  ) {
    posterUrl = FISHING_GUIDE_DEFAULT_POSTER;
  }
  if (
    (key === "hunting_guide" ||
      key === "hunting" ||
      key === "hunting_outfitter" ||
      key === "guided_hunting" ||
      key === "archery_guide") &&
    videoUrl === HUNTING_GUIDE_DEFAULT_LOOP
  ) {
    posterUrl = HUNTING_GUIDE_DEFAULT_POSTER;
  }
  if (key === "barber" || key === "barbershop" || key === "barber_shop" || key === "mens_grooming") {
    if (videoUrl === BARBER_DEFAULT_LOOP) posterUrl = BARBER_DEFAULT_POSTER;
    else if (videoUrl === BARBER_LEGACY_LOOP) posterUrl = BARBER_LEGACY_POSTER;
  }
  if (
    (key === "tattoo" ||
      key === "tattoo_shop" ||
      key === "tattoo_studio" ||
      key === "tattoo_parlor" ||
      key === "ink_studio") &&
    (videoUrl === TATTOO_DEFAULT_LOOP || videoUrl === TATTOO_LEGACY_LOOP)
  ) {
    posterUrl = TATTOO_DEFAULT_POSTER;
  }
  if (
    (key === "beauty_salon" || key === "hair_salon") &&
    videoUrl === BEAUTY_SALON_DEFAULT_LOOP
  ) {
    posterUrl = BEAUTY_SALON_DEFAULT_POSTER;
  }
  return {
    ...GLOBAL_FALLBACK,
    ...patch,
    nicheKey: key,
    label: tradeLabel || tradeType || GLOBAL_FALLBACK.label,
    videoUrl,
    posterUrl,
    plumbingNightDemo: patch?.plumbingNightDemo ?? GLOBAL_FALLBACK.plumbingNightDemo,
    overlay: patch?.overlay ?? GLOBAL_FALLBACK.overlay,
  };
}

/** Inline styles for a niche sign / nameplate overlay on the hero still. */
export function nicheSignOverlayStyle(sign: NicheSignOverlay): Record<string, string> {
  const style: Record<string, string> = {
    top: sign.top,
    left: sign.left,
    width: sign.width,
    fontSize: sign.fontScale,
    color: sign.color ?? "#050507",
    ...inlayOverflowStyle(),
  };
  if (sign.height) style.height = sign.height;
  if (sign.skew) style.transform = sign.skew;
  return style;
}

/** Canonical electrical hero URLs (loop may 404 until uploaded; poster always paints). */
export function electricalDefaultHeroMedia(): { videoUrl: string; posterUrl: string } {
  return { videoUrl: ELECTRICAL_DEFAULT_LOOP, posterUrl: ELECTRICAL_DEFAULT_POSTER };
}

export function hvacDefaultHeroMedia(): { videoUrl: string; posterUrl: string } {
  return { videoUrl: HVAC_DEFAULT_LOOP, posterUrl: HVAC_DEFAULT_POSTER };
}

export function hvacBillboardOverlayStyle(): Record<string, string> {
  return nicheSignOverlayStyle(HVAC_BILLBOARD_SIGN);
}

export function hvacVanOverlayStyle(): Record<string, string> {
  return nicheSignOverlayStyle(HVAC_VAN_PANEL_SIGN);
}

export function autoRepairDefaultHeroMedia(): { videoUrl: string; posterUrl: string } {
  return { videoUrl: AUTO_REPAIR_DEFAULT_LOOP, posterUrl: AUTO_REPAIR_DEFAULT_POSTER };
}

export function autoRepairSignOverlayStyle(): Record<string, string> {
  return nicheSignOverlayStyle(AUTO_REPAIR_SHOP_SIGN);
}

export function fishingGuideDefaultHeroMedia(): { videoUrl: string; posterUrl: string } {
  return { videoUrl: FISHING_GUIDE_DEFAULT_LOOP, posterUrl: FISHING_GUIDE_DEFAULT_POSTER };
}

/** Drift-boat hull vinyl lettering (no box — shadow + cyan rim in CSS). */
export function fishingGuideSignOverlayStyle(): Record<string, string> {
  const base = nicheSignOverlayStyle(FISHING_GUIDE_HULL_SIGN);
  return {
    ...base,
    textShadow: "0 1px 4px rgba(5, 5, 7, 0.92), 0 0 10px rgba(0, 255, 204, 0.35)",
    letterSpacing: "0.08em",
    fontWeight: "800",
    textTransform: "uppercase",
  };
}

export function fishingGuideHullLettering(
  businessName: string,
  phone: string,
): { businessLine: string; phoneLine: string } {
  const businessLine = clampInlayBusinessName(businessName).toUpperCase();
  const phoneLine = clampInlayPhone(phone);
  return { businessLine, phoneLine };
}

export function huntingGuideDefaultHeroMedia(): { videoUrl: string; posterUrl: string } {
  return { videoUrl: HUNTING_GUIDE_DEFAULT_LOOP, posterUrl: HUNTING_GUIDE_DEFAULT_POSTER };
}

/** Canopy shadow crest — left-aligned, no box background. */
export function huntingGuideSignOverlayStyle(): Record<string, string> {
  const base = nicheSignOverlayStyle(HUNTING_GUIDE_CANOPY_SIGN);
  return {
    ...base,
    textAlign: "left",
    textShadow: "0 2px 10px rgba(5, 5, 7, 0.96), 0 0 18px rgba(0, 0, 0, 0.85)",
    letterSpacing: "0.06em",
    fontWeight: "800",
    lineHeight: "1.12",
  };
}

export function huntingGuideCrestLettering(
  businessName: string,
  phone: string,
): { businessLine: string; phoneLine: string } {
  const businessLine = clampInlayBusinessName(businessName);
  const phoneLine = clampInlayPhone(phone);
  return { businessLine, phoneLine };
}

export function barberDefaultHeroMedia(): { videoUrl: string; posterUrl: string } {
  return { videoUrl: BARBER_DEFAULT_LOOP, posterUrl: BARBER_DEFAULT_POSTER };
}

/** Engraved clipper nameplate (rotated plaque, no box). */
export function barberSignOverlayStyle(): Record<string, string> {
  const base = nicheSignOverlayStyle(BARBER_CLIPPER_PLAQUE_SIGN);
  return {
    ...base,
    textShadow: "0 1px 0 rgba(255, 255, 255, 0.45)",
    letterSpacing: "0.07em",
    fontWeight: "800",
    textTransform: "uppercase",
    textAlign: "center",
  };
}

export function barberPlaqueLettering(
  businessName: string,
  phone: string,
): { businessLine: string; phoneLine: string } {
  const businessLine = clampInlayBusinessName(businessName).toUpperCase();
  const phoneLine = clampInlayPhone(phone);
  return { businessLine, phoneLine };
}

export function tattooDefaultHeroMedia(): { videoUrl: string; posterUrl: string } {
  return { videoUrl: TATTOO_DEFAULT_LOOP, posterUrl: TATTOO_DEFAULT_POSTER };
}

export function beautySalonDefaultHeroMedia(): { videoUrl: string; posterUrl: string } {
  return { videoUrl: BEAUTY_SALON_DEFAULT_LOOP, posterUrl: BEAUTY_SALON_DEFAULT_POSTER };
}

/** Lower-left obsidian glass plaque on the mat zone. */
export function tattooSignOverlayStyle(): Record<string, string> {
  const base = nicheSignOverlayStyle(TATTOO_MAT_PLAQUE_SIGN);
  return {
    ...base,
    textAlign: "left",
    background: "rgba(5, 5, 7, 0.78)",
    backdropFilter: "blur(8px)",
    WebkitBackdropFilter: "blur(8px)",
    borderLeft: "3px solid #00ffcc",
    borderRadius: "6px",
    padding: "8px 12px",
    boxSizing: "border-box",
    fontWeight: "800",
    lineHeight: "1.15",
    letterSpacing: "0.04em",
  };
}

export function tattooPlaqueLettering(
  businessName: string,
  phone: string,
): { businessLine: string; phoneLine: string } {
  const businessLine = clampInlayBusinessName(businessName);
  const phoneLine = clampInlayPhone(phone);
  return { businessLine, phoneLine };
}

export function formatVanCallout(businessName: string, phone: string): string {
  return formatInlayVanCallout(businessName, phone);
}

export function plumbingNightPreviewUrl(origin: string, businessName: string, phone: string): string {
  const base = `${origin.replace(/\/$/, "")}/demos/plumbing-night/index.html`;
  const q = new URLSearchParams();
  if (businessName.trim()) q.set("b", businessName.trim().slice(0, 60));
  if (phone.trim()) q.set("phone", phone.trim().slice(0, 40));
  q.set("poster", "1");
  const qs = q.toString();
  return qs ? `${base}?${qs}` : base;
}