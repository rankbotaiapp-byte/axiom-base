/**
 * Vision / offline checks: social captions must not claim work absent from the proof still.
 */

const STOP = new Set([
  "the",
  "and",
  "for",
  "with",
  "your",
  "our",
  "this",
  "that",
  "from",
  "book",
  "call",
  "today",
  "area",
  "local",
  "team",
  "job",
  "on",
  "in",
  "at",
  "we",
  "a",
  "an",
  "is",
  "are",
  "to",
  "of",
  "—",
  "-",
  "·",
]);

const TRADE_ACTION_RE =
  /\b(replaced|installed|repaired|fixed|cleared|snaked|scoped|upgraded|rewired|serviced|maintained|unclogged|diagnosed|patched|sealed|flushed|descaled)\b/i;

export type VisionGroundingVerdict = {
  visible_work: string[];
  caption_supported: boolean;
  unsupported_claims: string[];
};

export function normalizeGroundingPhrase(value: string): string {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function tokenizeGroundingPhrase(value: string): string[] {
  const norm = normalizeGroundingPhrase(value);
  if (!norm) return [];
  return norm
    .split(" ")
    .map((t) => t.trim())
    .filter((t) => t.length >= 3 && !STOP.has(t));
}

export function evaluateCaptionAgainstVisibleWork(
  caption: string,
  visibleWork: string[],
): { ok: true } | { ok: false; unsupported: string[] } {
  const captionNorm = normalizeGroundingPhrase(caption);
  const visibleTokens = new Set<string>();
  for (const line of visibleWork) {
    for (const token of tokenizeGroundingPhrase(line)) visibleTokens.add(token);
  }
  if (visibleTokens.size === 0) {
    return { ok: false, unsupported: ["no_visible_trade_work"] };
  }
  const unsupported: string[] = [];
  const actionMatch = caption.match(TRADE_ACTION_RE);
  if (actionMatch?.[1]) {
    const verb = normalizeGroundingPhrase(actionMatch[1]);
    const supported =
      visibleTokens.has(verb) ||
      [...visibleTokens].some((t) => verb.includes(t) || t.includes(verb));
    if (!supported) unsupported.push(actionMatch[1]);
  }
  for (const token of tokenizeGroundingPhrase(caption)) {
    if (visibleTokens.has(token)) continue;
    if (token.length < 5) continue;
    if (/^\d+$/.test(token)) continue;
    const inVisiblePhrase = [...visibleTokens].some((v) => v.includes(token) || token.includes(v));
    if (!inVisiblePhrase && TRADE_ACTION_RE.test(token)) unsupported.push(token);
  }
  const unique = [...new Set(unsupported.map((s) => s.trim()).filter(Boolean))];
  if (unique.length) return { ok: false, unsupported: unique };
  return { ok: true };
}

export function parseVisionGroundingVerdict(raw: unknown): VisionGroundingVerdict | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  const visible = Array.isArray(row.visible_work)
    ? row.visible_work.map((v) => String(v).trim()).filter(Boolean).slice(0, 12)
    : [];
  const unsupported = Array.isArray(row.unsupported_claims)
    ? row.unsupported_claims.map((v) => String(v).trim()).filter(Boolean).slice(0, 8)
    : [];
  return {
    visible_work: visible,
    caption_supported: row.caption_supported === true,
    unsupported_claims: unsupported,
  };
}

/** Strict fallback when vision is unavailable: caption trade verbs must appear in the owner note. */
export function offlineProofCaptionGrounding(
  caption: string,
  ownerNote: string,
): { ok: true } | { ok: false; reason: string } {
  const captionNorm = normalizeGroundingPhrase(caption);
  const noteNorm = normalizeGroundingPhrase(ownerNote);
  if (!captionNorm || !noteNorm) return { ok: false, reason: "caption_or_note_missing" };
  const actionMatch = caption.match(TRADE_ACTION_RE);
  if (actionMatch?.[1]) {
    const verb = normalizeGroundingPhrase(actionMatch[1]);
    if (!noteNorm.includes(verb)) {
      return { ok: false, reason: `caption_claims_${actionMatch[1]}_not_in_note` };
    }
  }
  for (const token of tokenizeGroundingPhrase(caption)) {
    if (noteNorm.includes(token)) continue;
    if (token.length < 6) continue;
    if (TRADE_ACTION_RE.test(token) && !noteNorm.includes(token)) {
      return { ok: false, reason: `caption_term_${token}_not_grounded` };
    }
  }
  return { ok: true };
}

export function groundingFailureMessage(unsupported: string[]): string {
  const list = unsupported.slice(0, 3).join(", ");
  return list
    ? `That caption claims work we cannot see in the photo (${list}). Edit the note or retake the shot.`
    : "That caption is not grounded in the jobsite photo. Edit the note or retake the shot.";
}