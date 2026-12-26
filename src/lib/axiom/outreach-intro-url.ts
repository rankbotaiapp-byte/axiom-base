/** Email CTA + landing player: personalized preview with intro autoplay. */
export function withOutreachIntroAutoplay(previewUrl: string): string {
  const raw = previewUrl.trim();
  if (!raw || !/^https?:\/\//i.test(raw)) return raw;
  try {
    const url = new URL(raw);
    url.searchParams.set("autoplay_intro", "1");
    if (!url.searchParams.get("greet")) url.searchParams.set("greet", "1");
    return url.toString();
  } catch {
    return raw.includes("autoplay_intro=1")
      ? raw
      : `${raw}${raw.includes("?") ? "&" : "?"}autoplay_intro=1&greet=1`;
  }
}

const PREVIEW_URL =
  /https:\/\/[^\s<>"']+(?:\/t\/[a-z0-9-]+(?:\?[^\s<>"']*)?|\/?\?(?:[^\s<>"']*niche=|[^\s<>"']*lead_id=)[^\s<>"']*)/i;

/** First storefront preview URL in a plain-text outreach body. */
export function extractOutreachPreviewUrl(body: string): string {
  const match = String(body ?? "").match(PREVIEW_URL);
  return match?.[0]?.replace(/[).,]+$/, "") ?? "";
}