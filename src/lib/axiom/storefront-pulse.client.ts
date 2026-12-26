import type { StorefrontAttribution } from "./storefront-attribution";
import type { PulseKind } from "./owner-desk-pulse";

export function sendStorefrontPulse(input: {
  slug: string;
  kind: PulseKind;
  attribution?: Pick<StorefrontAttribution, "tileId" | "utmCampaign" | "postId" | "service"> | null;
  service?: string;
}): void {
  const slug = input.slug.trim();
  if (!slug || typeof window === "undefined") return;
  const body = {
    slug,
    kind: input.kind,
    tileId: input.attribution?.tileId || undefined,
    utmCampaign: input.attribution?.utmCampaign || undefined,
    postId: input.attribution?.postId || undefined,
    service: input.service || input.attribution?.service || undefined,
  };
  void fetch("/api/storefront/pulse", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    keepalive: true,
  }).catch(() => undefined);
}
