/** Master dataset browser — state + 8-niche filters (pure). */

export const DATASET_BROWSER_NICHES = [
  { id: "plumbing", label: "Plumbing" },
  { id: "electrical", label: "Electrical" },
  { id: "hvac", label: "HVAC" },
  { id: "auto_repair", label: "Auto repair" },
  { id: "fishing_guide", label: "Fishing guide" },
  { id: "hunting_guide", label: "Hunting guide" },
  { id: "barber", label: "Barber" },
  { id: "tattoo", label: "Tattoo" },
] as const;

export type DatasetBrowserNicheId = (typeof DATASET_BROWSER_NICHES)[number]["id"];

export const DATASET_PULL_LIMIT = 50;

export const DATASET_IMAGE_TABS = [
  {
    id: "has_image" as const,
    label: "Has image (edit & Axiom upgrade)",
    hint: "Scraped or uploaded photo URL — open the drawer to upgrade their hero.",
  },
  {
    id: "no_image" as const,
    label: "No image (default hero ready)",
    hint: "No web photo — niche default poster + .mp4 loop with business name & phone inlaid.",
  },
];

export type DatasetImageTabId = (typeof DATASET_IMAGE_TABS)[number]["id"];

export const US_STATE_OPTIONS = [
  "AL", "AK", "AZ", "AR", "CA", "CO", "CT", "DE", "FL", "GA",
  "HI", "ID", "IL", "IN", "IA", "KS", "KY", "LA", "ME", "MD",
  "MA", "MI", "MN", "MS", "MO", "MT", "NE", "NV", "NH", "NJ",
  "NM", "NY", "NC", "ND", "OH", "OK", "OR", "PA", "RI", "SC",
  "SD", "TN", "TX", "UT", "VT", "VA", "WA", "WV", "WI", "WY", "DC",
] as const;