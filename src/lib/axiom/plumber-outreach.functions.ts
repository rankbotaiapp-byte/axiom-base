import { createServerFn } from "@tanstack/react-start";
import type { OnboardSuccessRead } from "./onboard-success";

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
    const res = await fetch(`/api/onboard/success?session_id=${encodeURIComponent(sessionId)}`, {
      credentials: "include",
    });
    const body = (await res.json().catch(() => ({}))) as OnboardSuccessRead & { error?: string };
    if (!res.ok) {
      throw new Error(typeof body.error === "string" ? body.error : "Checkout session could not be confirmed.");
    }
    return body;
  });

export const grantOnboardLaunch = createServerFn({ method: "POST" })
  .validator((d: Record<string, unknown> = {}) => d)
  .handler(async ({ data }) => {
    const payload = (data ?? {}) as Record<string, unknown>;
    const res = await fetch("/api/onboard/launch", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string; deskPath?: string; shopSlug?: string; claimToken?: string };
    if (!res.ok) {
      throw new Error(typeof body.error === "string" ? body.error : "Launch did not finish. Try again.");
    }
    return body;
  });

export default triggerPlumberCampaign;
