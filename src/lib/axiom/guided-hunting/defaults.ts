import type { GuidedHuntingConfig } from './types';

export const defaultGuidedHuntingConfig: GuidedHuntingConfig = {
  tenantId: 'rogue-hunting-guides',
  business: {
    name: 'YOUR GUIDE SERVICE',
    tagline: '24/7 AI Booking',
    phone: '(541) 555-0177',
    email: 'hunts@example.com',
    locationTags: ['West-side elk', 'High-basin deer', 'Spring bear', 'Pack-in country'],
    serviceArea: 'Western guide service — trophy elk, backcountry mule deer, bear, and stock-supported pack-ins.',
    licenseLine: 'Licensed & insured outfitter · Two hunters per guide on elk and deer · Tags and licenses issued by the state.',
  },
  hero: {
    eyebrow: 'Western guide service',
    headline: 'Book the hunt while the elk are talking.',
    subhead:
      'Trophy elk, backcountry mule deer, bear, and stock-supported pack-ins. Small parties. Camp handled. Confirmed while you are still in the field.',
    videoSrc: '/media/hunting-hero.mp4',
    posterSrc: '/media/hunting-hero-poster.webp',
    primaryCta: 'Book a Hunt',
    secondaryCta: 'See packages',
    pills: ['Licensed & insured', 'Two hunters per guide', 'Stock on pack-ins'],
  },
  stats: [
    { value: 'Licensed', label: 'Insured outfitter' },
    { value: '2:1', label: 'Hunters per guide' },
    { value: '4', label: 'Guided hunt packages' },
    { value: '24/7', label: 'Trip desk replies' },
  ],
  pricing: {
    eyebrow: 'Guided hunt packages',
    heading: 'Four ways onto the mountain.',
    subhead: 'Choose a hunt, set party and dates. We call to confirm — nights and weekends included.',
    maxHunters: 6,
    reserveCta: 'Hold this hunt',
    finePrint:
      'License and tag not included. Dates are requests until confirmed by phone. Deposits hold the guide after we confirm.',
    tiers: [
      {
        id: 'elk',
        name: 'Trophy Bull Elk',
        duration: '5 days',
        tag: 'Rifle · Archery',
        season: 'Sept bugle · Nov rifle',
        price: 4850,
        blurb: 'Glass ridges at first light and move when a bull answers.',
        includes: 'Guide, spike camp, meat care',
      },
      {
        id: 'deer',
        name: 'Backcountry Mule Deer',
        duration: '4 days',
        tag: 'Rifle · Muzzleloader',
        season: 'October high country',
        price: 3450,
        blurb: "Open basins and long sits for bucks that don't live by a road.",
        includes: 'Guide, glass, field care',
        featured: true,
      },
      {
        id: 'bear',
        name: 'Black Bear & Predator',
        duration: '3 days',
        tag: 'Rifle · Calling',
        season: 'Spring bear · Winter fur',
        price: 2150,
        blurb: 'Spot-and-stalk bear, plus a predator set if you want the night work.',
        includes: 'Guide, calls, hide care',
      },
      {
        id: 'pack',
        name: 'Multi-Day Pack-In Hunts',
        duration: '7 days',
        tag: 'Any legal weapon',
        season: 'Elk or deer units',
        price: 6900,
        blurb: 'Stock hauls camp in. You hunt from a tent that is already up.',
        includes: 'Stock, wall tent, two guides',
      },
    ],
  },
  outfitter: {
    eyebrow: 'Guides, gear & field',
    heading: 'Who walks in with you.',
    cards: [
      {
        eyebrow: 'Lead guides',
        heading: 'Small parties, named guides',
        title: 'Lead guides',
        body: 'You hunt with the person who scouted the drainage. Two hunters per guide on elk and deer.',
        lines: ['Mara Voss — elk & bear, 18 seasons', 'Cole Brennan — mule deer & glass'],
      },
      {
        eyebrow: 'Pack stock & gear',
        heading: 'Camp is up before you are',
        title: 'Pack stock',
        body: 'Mules pack the wall tent, stove, and meat panniers. You carry a day kit, not the kitchen.',
      },
      {
        eyebrow: 'Trophy units',
        heading: 'Country we actually walk',
        title: 'Trophy units',
        body: 'West-side bugle timber, high-basin mule deer, and spring bear slopes. We book the unit on the tag you hold.',
      },
    ],
  },
  faq: {
    eyebrow: 'Season & tag FAQ',
    heading: 'Before you send a deposit.',
    items: [
      {
        question: 'When are the seasons?',
        answer:
          'Archery elk is the September bugle. Rifle elk is late October into November and shifts by unit. Mule deer is October. Bear is mostly spring. We lock dates to the tag you hold.',
      },
      {
        question: 'Do you sell tags?',
        answer:
          "No. Licenses and tags come from the state. If your tag doesn't fit the country we cover, we'll say so before a deposit.",
      },
      {
        question: 'What does the price include?',
        answer:
          'A licensed guide, the plan, field dressing, and meat care to the trailhead. Pack-ins add stock, a wall tent, and camp meals. Not included: license, tag, travel, taxidermy, or gratuity.',
      },
      {
        question: 'How hard is the country?',
        answer:
          'Day hunts are steep and off-trail, usually 3–7 miles. Pack-ins ride in, then hunt on foot. We send a fitness note before any deposit.',
      },
      {
        question: 'How do deposits work?',
        answer:
          'A deposit holds the guide after we confirm by phone, nights and weekends included. The balance is due before you ride out.',
      },
    ],
  },
  lead: {
    eyebrow: 'Booking & inquiry',
    heading: 'Hold a guide.',
    subhead: 'Three steps on the form — we call to confirm, nights and weekends included.',
    submitLabel: 'Send inquiry',
    smsConsentText:
      'Text me about this hunt. I agree to receive automated booking texts at this number. Consent is not a condition of purchase. Msg & data rates may apply. Reply STOP to opt out.',
    successTitle: "We'll call you.",
    successBody: 'Check your phone and inbox. Your outfitter confirms dates and deposit once the hunt is locked.',
    endpoint: '/api/axiom/leads',
  },
  seo: {
    title: 'Western Guided Hunting | Elk, Deer & Pack-In Hunts',
    description:
      'Trophy elk, backcountry mule deer, bear, and multi-day pack-in hunts. Licensed guides, small parties, 24/7 booking.',
  },
};