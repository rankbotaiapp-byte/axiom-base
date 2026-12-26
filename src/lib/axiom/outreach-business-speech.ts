import { businessNameOnFile } from "./outreach-addressing";

/** Strip legal suffixes and tagline tails so TTS sounds natural. */
export function spokenBusinessName(businessName: string | null | undefined): string {
  const onFile = businessNameOnFile(businessName);
  if (!onFile) return "";
  const normalized = onFile.replace(/[‐-―−—–]/g, "-");
  const head = normalized.split(/\s+-\s+|\s+[:|]\s+|\s*\|\s*/)[0]?.trim() || onFile;
  const short =
    head.replace(/\s*,?\s*(llc|l\.l\.c\.|inc\.?|incorporated|co\.?|company|corp\.?|corporation|ltd\.?|limited)\.?$/i, "").trim() ||
    head;
  return short.slice(0, 80);
}