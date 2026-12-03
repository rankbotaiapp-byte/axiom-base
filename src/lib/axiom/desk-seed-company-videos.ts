/**
 * Two-shop outreach batch seed (`docs/desk-seed-company-videos.csv`).
 * Pure parse + validation; Supabase sync lives in desk-seed-company-videos.server.ts.
 */

export type DeskSeedCompanyRow = {
  leadSlug: string;
  businessName: string;
  outreachDisplayName: string;
  contactPhone: string;
  contactEmail: string;
  city: string;
  county: string;
  state: string;
  tradeType: string;
  niche: string;
  heroImageUrl: string;
  heroVideoUrl: string;
  visualMode: string;
  visualStatus: string;
  website: string;
  shopSlug: string;
  batchOrder: number;
};

const HEADER = [
  "lead_slug",
  "business_name",
  "outreach_display_name",
  "contact_phone",
  "contact_email",
  "city",
  "county",
  "state",
  "trade_type",
  "niche",
  "hero_image_url",
  "hero_video_url",
  "visual_mode",
  "visual_status",
  "website",
  "shop_slug",
  "batch_order",
] as const;

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (quoted) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      out.push(cell);
      cell = "";
    } else cell += ch;
  }
  out.push(cell);
  return out;
}

export function parseDeskSeedCompanyVideosCsv(text: string): DeskSeedCompanyRow[] {
  const lines = text.split(/\r?\n/).map((row) => row.trim()).filter(Boolean);
  if (!lines.length) return [];
  const header = parseCsvLine(lines[0]!);
  if (header.join(",") !== HEADER.join(",")) {
    throw new Error("desk-seed-company-videos.csv header mismatch");
  }
  return lines.slice(1).map((line) => {
    const cols = parseCsvLine(line);
    if (cols.length < HEADER.length) throw new Error(`Invalid CSV row: ${line}`);
    return {
      leadSlug: cols[0]!.trim(),
      businessName: cols[1]!.trim(),
      outreachDisplayName: cols[2]!.trim(),
      contactPhone: cols[3]!.trim(),
      contactEmail: cols[4]!.trim(),
      city: cols[5]!.trim(),
      county: cols[6]!.trim(),
      state: cols[7]!.trim(),
      tradeType: cols[8]!.trim(),
      niche: cols[9]!.trim(),
      heroImageUrl: cols[10]!.trim(),
      heroVideoUrl: cols[11]!.trim(),
      visualMode: cols[12]!.trim(),
      visualStatus: cols[13]!.trim(),
      website: cols[14]!.trim(),
      shopSlug: cols[15]!.trim(),
      batchOrder: Number(cols[16]) || 0,
    };
  });
}

export const DESK_SEED_SLUGS = ["stedfast-plumbing-drain", "grants-pass-electric"] as const;

export function isDeskSeedLeadSlug(slug: string): boolean {
  return (DESK_SEED_SLUGS as readonly string[]).includes(slug.trim().toLowerCase());
}

/** Reject 555 central-office placeholders in the outreach batch. */
export function deskSeedPhoneOk(phone: string): boolean {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 10) return false;
  const nxx = digits.length >= 10 ? digits.slice(-10, -7) : "";
  return nxx !== "555";
}