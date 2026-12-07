import type { GuidedFishingConfig } from './types';

/**
 * Default template content: Rogue River charter storefront.
 * Tenant overrides are deep-merged on top of this (arrays replace wholesale).
 */
export const defaultGuidedFishingConfig: GuidedFishingConfig = {
  tenantId: 'rogue-river-apex-guides',
  business: {
    name: 'River Guides',
    tagline: 'Drift & jet boat · Catch & release on the Rogue.',
    phone: '(541) 555-0142',
    email: 'trips@example.com',
    locationTags: ['Upper Rogue', 'Holy Water', 'Shady Cove', 'Gold Hill', 'Rogue River', 'Grants Pass', 'Applegate'],
    serviceArea: 'Rogue Valley — drift boat and jet boat trips on Southern Oregon mountain rivers',
    licenseLine: 'Oregon State Marine Board registered outfitter & guide · Reg. # (add yours) · Fully insured',
  },
  hero: {
    eyebrow: 'Rogue Valley · Drift & jet boat',
    headline: 'Clear water. Wild trout. Back in the river.',
    subhead:
      'Guided drift boat and jet boat trips on Southern Oregon rivers. Gear and flies included, barbless catch-and-release, and a guide who reads this water every season.',
    videoSrc: '/media/fishing-hero.mp4',
    posterSrc: '/media/fishing-hero-poster.webp',
    primaryCta: 'Book a trip',
    secondaryCta: 'Call the guide',
  },
  stats: [
    { value: 'Barbless', label: 'Catch & release only' },
    { value: '100%', label: 'Gear & flies included' },
    { value: '4', label: 'Trip packages · one river' },
    { value: '24/7', label: 'Trip desk replies' },
  ],
  pricing: {
    eyebrow: 'Trips & rates',
    heading: 'Pick your run',
    subhead: 'Rates are per boat, not per person. Choose a trip, pick a date, and we hold it while we confirm flow and conditions.',
    maxAnglers: 4,
    reserveCta: 'Hold this date',
    finePrint:
      'Oregon angling license and tags not included. Dates are requests until confirmed by your guide. Jet boat capacity up to four anglers.',
    tiers: [
      {
        id: 'half-day',
        name: 'Half-Day Drift',
        price: 375,
        duration: '4 hrs · drift boat · 1–2 anglers',
        blurb: 'Morning or evening water on the best stretch of the day. Ideal for a first trip or a tight schedule.',
        includes: ['Drift boat & guide', 'Rods, reels, flies & tackle', 'Water & snacks'],
      },
      {
        id: 'full-day',
        name: 'Full-Day Drift',
        price: 595,
        duration: '8 hrs · drift boat · 1–2 anglers',
        blurb: 'Miles of river, every run fished properly, lunch on the bank.',
        includes: ['Everything in the half-day', 'Riverside lunch', 'Fish photos sent to your phone'],
        featured: true,
      },
      {
        id: 'jet-boat',
        name: 'Jet Boat Run',
        price: 795,
        duration: '6 hrs · jet boat · up to 4',
        blurb: 'Cover long canyon runs fast, fish the pockets the drift boats cannot reach in a day.',
        includes: ['Jet boat & guide', 'Full tackle & flies', 'Shuttle logistics handled'],
      },
      {
        id: 'fly-clinic',
        name: 'Fly Clinic + Wade',
        price: 245,
        duration: '3 hrs · walk & wade · 1–3',
        blurb: 'Casting tune-up, river reading, and wading lanes on foot — great before a float trip.',
        includes: ['On-water instruction', 'Gear to borrow if needed', 'Seasonal fly patterns'],
      },
    ],
  },
  guide: {
    eyebrow: 'Your guide',
    heading: 'Reads this water run by run',
    name: 'Lead guide',
    bio: [
      'Every drift starts with the water in front of you — color, flow, and where the fish held yesterday. We row the lanes that match the season: wild trout, steelhead, and salmon when they are in.',
      'Rubber nets, barbless hooks, and quick in-water photos. The cold-water rule is simple: when the river runs warm, we rest it.',
    ],
    imageSrc: '/media/fishing-hero-poster.webp',
    imageAlt: 'Guide releasing a wild trout at the river edge',
  },
  fleet: {
    eyebrow: 'Drift & jet',
    heading: 'Boats built for rock, rapids, and long days',
    body: 'Welded-aluminum drift boat for two anglers plus a jet sled for canyon runs with up to four. Stable in pushy water, quiet in the tailouts.',
    imageSrc: '/media/fishing-hero-poster.webp',
    imageAlt: 'Drift boat on a clear mountain river in Southern Oregon',
  },
  gear: {
    eyebrow: 'Ethics & gear',
    heading: 'Show up with a license. We bring the rest.',
    body: 'Premium rods, barbless flies tied for this river, rubber nets, and polarized glasses to borrow.',
    items: ['Barbless hooks', 'Rubber nets', 'Wet-hand photos', 'Cold-water rest days'],
    imageSrc: '/media/fishing-hero-poster.webp',
    imageAlt: 'Fly rod and hand-tied patterns ready on the boat bench',
  },
  success: {
    eyebrow: 'Catch & release',
    heading: 'Handled wet, released strong',
    body: 'Wild fish go back. Low in the water, photo in seconds, then back to the run before you are off the river.',
    imageSrc: '/media/fishing-hero-poster.webp',
    imageAlt: 'Trout release splash in clear Rogue River water',
  },
  lead: {
    eyebrow: 'Get on the calendar',
    heading: 'Tell us when. We will tell you what is running.',
    subhead: 'Instant confirmation, then a personal reply from the trip desk with flow, weather, and open dates.',
    submitLabel: 'Send my request',
    smsConsentText:
      'Text me about this trip. I agree to receive automated booking texts at this number. Consent is not a condition of purchase. Msg & data rates may apply. Reply STOP to opt out.',
    successTitle: 'Request received',
    successBody: 'Check your phone and inbox for a confirmation. Your guide will follow up with conditions and dates.',
    endpoint: '/api/axiom/leads',
  },
  seo: {
    title: 'Rogue River Guided Fishing | Drift & Jet Boat Trips',
    description:
      'Catch-and-release guided fishing on the Rogue River. Half-day and full-day drifts, jet boat runs, and fly clinics in the Rogue Valley.',
  },
};