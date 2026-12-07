/**
 * Bounded copy for niche hero sign / nameplate overlays (Path A defaults).
 * Keeps long names and odd phone strings from breaking calibrated overlay boxes.
 */

export const INLAY_BUSINESS_MAX = 48;
export const INLAY_PHONE_MAX = 28;
export const INLAY_VAN_LINE_MAX = 56;

export function clampInlayText(raw: string, max: number): string {
  const text = raw.replace(/\s+/g, " ").trim();
  if (!text || max < 4) return text;
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).trimEnd()}…`;
}

export function clampInlayBusinessName(raw: string): string {
  return clampInlayText(raw, INLAY_BUSINESS_MAX);
}

export function clampInlayPhone(raw: string): string {
  const digits = raw.replace(/\s+/g, " ").trim();
  if (!digits) return "";
  return clampInlayText(digits, INLAY_PHONE_MAX);
}

/** Single-line van / nameplate callout (business · phone). */
export function formatInlayVanCallout(businessName: string, phone: string): string {
  const name = clampInlayBusinessName(businessName);
  const tel = clampInlayPhone(phone);
  if (!name) return tel;
  if (!tel) return name;
  return clampInlayText(`${name} · ${tel}`, INLAY_VAN_LINE_MAX);
}

/** CSS helpers merged into absolute overlay boxes. */
export function inlayOverflowStyle(): Record<string, string> {
  return {
    overflow: "hidden",
    textOverflow: "ellipsis",
    wordBreak: "break-word",
    hyphens: "auto",
  };
}