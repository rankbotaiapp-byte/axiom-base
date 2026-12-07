/**
 * Hand-made 16:9 storefront heroes for specific plumbing leads.
 *
 * A lead matches by any listed phone (10-digit national number) first, then by
 * normalized business name or alias. A match shows the still on the landing
 * carousel / storefront preview (as `hero.source = "custom"`) and rides along
 * with the Day 0 outreach message (MMS media on SMS, inline image on email).
 * Plumbing leads with no match keep the lit-van film with their name + phone inlaid.
 *
 * To add a hero: drop the PNG at `public/media/<key>.png` and set `ready: true`.
 * An approved /master custom hero on the lead row still wins over this table.
 * Pure module.
 */

export type CustomLeadHero = {
  key: string;
  businessName: string;
  aliases: readonly string[];
  /** 10-digit national numbers. */
  phones: readonly string[];
  /** Same-origin path under /media/. */
  stillUrl: string;
  /** false = slot reserved, file not dropped in yet. */
  ready: boolean;
};

export const CUSTOM_LEAD_HEROES: readonly CustomLeadHero[] = [
  {
    key: "eagar-plumbing",
    businessName: "Eagar Plumbing, LLC",
    aliases: ["Eagar Plumbing"],
    phones: ["5417736696"],
    stillUrl: "/media/eagar-plumbing.png",
    ready: true,
  },
  {
    key: "eagle-plumbing",
    businessName: "Eagle Plumbing NW",
    aliases: [],
    phones: ["5417783454"],
    stillUrl: "/media/eagle-plumbing.png",
    ready: true,
  },
  {
    key: "brooks-plumbing",
    businessName: "Brooks Plumbing",
    aliases: ["Brooks Plumbing Co"],
    phones: ["5415310664"],
    stillUrl: "/media/brooks-plumbing.png",
    ready: true,
  },
  {
    key: "hukills-plumbing",
    businessName: "Hukill's Inc.",
    aliases: ["Hukills", "Hukill's Plumbing", "Hukill's Heating & Plumbing"],
    // Listing number + the number painted on the wrap.
    phones: ["5417349000", "5413233000"],
    stillUrl: "/media/hukills-plumbing.png",
    ready: true,
  },
  {
    key: "tankersley-plumbing",
    businessName: "Tankersley Plumbing LLC",
    aliases: ["Tankersley Plumbing"],
    phones: ["5418793777"],
    stillUrl: "/media/tankersley-plumbing.png",
    ready: true,
  },
  {
    key: "hd-plumbing",
    businessName: "HD Plumbing",
    aliases: [],
    phones: ["5416460407"],
    stillUrl: "/media/hd-business.png",
    ready: true,
  },
  {
    key: "stedfast-plumbing-drain",
    businessName: "STEDFAST PLUMBING & DRAIN",
    aliases: ["Stedfast Plumbing & Drain", "Stedfast Plumbing & Drains LLC", "STEDFAST PLUMBING"],
    phones: ["5416603545"],
    stillUrl: "/media/stedfast-plumbing-drain.png",
    ready: true,
  },
  {
    key: "grants-pass-electric",
    businessName: "Grants Pass Electric",
    aliases: ["Grants Pass Electric LLC", "Grants Pass Electric Heating & Cooling"],
    phones: ["5416596375"],
    stillUrl: "/media/grants-pass-electric.png",
    ready: true,
  },
  {
    // Slot reserved: drop public/media/southern-oregon-plumbing.png, then flip ready.
    key: "southern-oregon-plumbing",
    businessName: "Southern Oregon Plumbing",
    aliases: [],
    phones: ["5414995565"],
    stillUrl: "/media/southern-oregon-plumbing.png",
    ready: false,
  },
];

export function heroPhoneKey(raw: string | null | undefined): string {
  const digits = String(raw ?? "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  return digits.length === 10 ? digits : "";
}

const NAME_SUFFIX = new Set(["llc", "inc", "co", "corp", "company", "the", "ltd"]);

export function heroNameKey(raw: string | null | undefined): string {
  return String(raw ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[‘’']/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter((word) => word && !NAME_SUFFIX.has(word))
    .join(" ");
}

/** Ready entries only. Phone beats name so a renamed listing still matches. */
export function findCustomLeadHero(lead: {
  businessName?: string | null;
  phone?: string | null;
}): CustomLeadHero | null {
  const ready = CUSTOM_LEAD_HEROES.filter((entry) => entry.ready);
  const phone = heroPhoneKey(lead.phone);
  if (phone) {
    const hit = ready.find((entry) => entry.phones.includes(phone));
    if (hit) return hit;
  }
  const name = heroNameKey(lead.businessName);
  if (!name) return null;
  return ready.find((entry) => [entry.businessName, ...entry.aliases].some((n) => heroNameKey(n) === name)) ?? null;
}

/**
 * Absolute URL a carrier or mail client can fetch. Only public https origins:
 * localhost / http previews return "" so no message points at an unreachable file.
 */
export function publicHeroUrl(origin: string, stillUrl: string): string {
  const base = origin.trim().replace(/\/$/, "");
  if (!/^https:\/\//i.test(base) || /^https:\/\/(localhost|127\.|0\.0\.0\.0)/i.test(base)) return "";
  if (!stillUrl.startsWith("/media/")) return "";
  return `${base}${stillUrl}`;
}
