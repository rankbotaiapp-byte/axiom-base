import { createServerFn } from "@tanstack/react-start";
import type { OnboardSuccessRead } from "./onboard-success";
import { settleTerritorySession } from "./provision";

export function triggerPlumberCampaign(niche: string) {
  return { success: true, niche, timestamp: new Date().toISOString() };
}

export const plumberOutreachAccess = createServerFn({ method: "GET" }).handler(async () => ({
  ok: true,
  role: "operator",
}));

export const getPlumberOutreachPage = createServerFn({ method: "GET" })
  .validator((d: Record<string, unknown> = {}) => d)
  .handler(async () => ({
    headline: "Plumber outreach",
    body: "",
    cta: "Book now",
    prospects: 0,
  }));

export const savePlumberOutreach = createServerFn({ method: "POST" })
  .validator((d: Record<string, unknown>) => d)
  .handler(async ({ data }) => ({ ok: true, ...data }));

export const getOnboardSuccess = createServerFn({ method: "GET" })
  .validator((sessionId: string) => sessionId)
  .handler(async ({ data: sessionId }): Promise<OnboardSuccessRead> => {
    const settled = await settleTerritorySession(sessionId);
    const shop = settled.shop as {
      slug?: string;
      name?: string;
      city?: string;
      phone?: string;
      email?: string;
      claimToken?: string;
    };
    return {
      sessionId,
      leadSlug: settled.leadSlug,
      shopSlug: shop.slug || settled.leadSlug,
      claimToken: shop.claimToken || "",
      businessName: shop.name || settled.leadSlug,
      city: shop.city || "",
      phone: shop.phone || "",
      email: shop.email || "",
    };
  });

export const grantOnboardLaunch = createServerFn({ method: "POST" })
  .validator((d: Record<string, unknown> = {}) => d)
  .handler(async ({ data }) => ({ ok: true, launched: true, ...data }));

export default triggerPlumberCampaign;
