/**
 * Guided-hunting niche module — tenant config contract.
 */

export interface PricingTier {
  id: string;
  name: string;
  price: number;
  priceSuffix?: string;
  duration: string;
  tag: string;
  season: string;
  blurb: string;
  includes: string;
  featured?: boolean;
  depositUrl?: string;
}

export interface Stat {
  label: string;
  value: string;
}

export interface OutfitterCard {
  eyebrow: string;
  heading: string;
  title: string;
  body: string;
  lines?: string[];
}

export interface FaqItem {
  question: string;
  answer: string;
}

export interface GuidedHuntingConfig {
  tenantId: string;
  business: {
    name: string;
    tagline: string;
    phone: string;
    email: string;
    locationTags: string[];
    serviceArea: string;
    licenseLine: string;
  };
  hero: {
    eyebrow: string;
    headline: string;
    subhead: string;
    videoSrc: string;
    posterSrc: string;
    primaryCta: string;
    secondaryCta: string;
    pills: string[];
  };
  stats: Stat[];
  pricing: {
    eyebrow: string;
    heading: string;
    subhead: string;
    tiers: PricingTier[];
    maxHunters: number;
    reserveCta: string;
    finePrint: string;
  };
  outfitter: {
    eyebrow: string;
    heading: string;
    cards: OutfitterCard[];
  };
  faq: {
    eyebrow: string;
    heading: string;
    items: FaqItem[];
  };
  lead: {
    eyebrow: string;
    heading: string;
    subhead: string;
    submitLabel: string;
    smsConsentText: string;
    successTitle: string;
    successBody: string;
    endpoint: string;
  };
  seo: {
    title: string;
    description: string;
  };
}

export type DeepPartial<T> = T extends (infer U)[]
  ? U[]
  : T extends object
    ? { [K in keyof T]?: DeepPartial<T[K]> }
    : T;

export interface HuntSelection {
  tierId: string;
  startDate: string;
  endDate: string;
  party: number;
  flexible: boolean;
}