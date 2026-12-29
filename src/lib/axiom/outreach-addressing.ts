/**
 * Business-name-first salutations for cold outreach email (and shared preview/send paths).
 * Uses the lead's on-file `business_name` with exact casing; trade phrase only when empty.
 */

/** Whitespace-normalized on-file business name; empty when missing. */
export function businessNameOnFile(value: string | null | undefined): string {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function clipAtWord(value: string, max: number): string {
  if (value.length <= max) return value;
  const cut = value.slice(0, max + 1);
  const space = cut.lastIndexOf(" ");
  return (space > 8 ? cut.slice(0, space) : value.slice(0, max)).trim();
}

/** Legal-style primary name before tagline separators (preserves on-file casing). */
function primaryBusinessSegment(onFile: string): string {
  const normalized = onFile.replace(/[‐-―−—–]/g, "-");
  const head = normalized.split(/\s+-\s+|\s+[:|]\s+|\s*\|\s*/)[0]?.trim();
  return head || onFile;
}

/** Display label for subjects and greetings. */
export function outreachBusinessDisplay(
  businessName: string | null | undefined,
  tradePhrase?: string | null,
): string {
  const name = businessNameOnFile(businessName);
  if (name) return name;
  const trade = businessNameOnFile(tradePhrase);
  if (trade) return trade;
  return "your shop";
}

/** Opening line for plain-text cold email touch 1 (includes trailing newline when multi-line). */
export function outreachEmailOpeningLine(
  businessName: string | null | undefined,
  tradePhrase?: string | null,
  maxNameChars = 40,
): string {
  const name = businessNameOnFile(businessName);
  if (name) return `Hey ${clipAtWord(primaryBusinessSegment(name), maxNameChars)} team,`;
  const trade = businessNameOnFile(tradePhrase);
  if (trade) return `Hey ${trade},`;
  return "Hi there,";
}

const UNRESOLVED_PLACEHOLDER =
  /\{\{?\s*(?:businessName|business_name|company_name|firstName|first_name|owner|business|url|previewUrl|preview_link|claimUrl|trade|county|city|reviews|website|line|video|video_thumb|address|signature|stopLine)\s*\}?\}|\[Business\s+Name\]/gi;

const BAD_LITERALS = /\b(undefined|null)\b/g;

/**
 * Last-mile scrub so rendered subjects/bodies never ship literal template tokens.
 */
export function scrubUnresolvedOutreachPlaceholders(text: string): string {
  let out = String(text ?? "");
  out = out.replace(UNRESOLVED_PLACEHOLDER, "");
  out = out.replace(BAD_LITERALS, "");
  return out
    .split("\n")
    .map((line) => line.replace(/[ \t]{2,}/g, " ").trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function outreachCopyHasUnresolvedPlaceholders(text: string): boolean {
  const sample = String(text ?? "");
  if (UNRESOLVED_PLACEHOLDER.test(sample)) return true;
  UNRESOLVED_PLACEHOLDER.lastIndex = 0;
  return BAD_LITERALS.test(sample);
}