/**
 * Live Meta Graph API + Google Business Profile publish calls.
 * Used by social-publish.server and OAuth-based autopilot adapters.
 */

import { composeSocialPublishJob } from "./autopilot-content.ts";
import type {
  GraphFeedPayload,
  GbpLocalPostPayload,
  InstagramMediaPayload,
  PublishPlatform,
} from "./social-publish.ts";

const GRAPH = "https://graph.facebook.com/v21.0";

export type LiveSocialAccount = {
  shop_id: string;
  platform: PublishPlatform;
  page_id: string;
  ig_user_id: string;
  gbp_account_id: string;
  gbp_location_id: string;
  access_token: string;
  refresh_token?: string;
};

export async function fetchPublishWithRetry(url: string | URL, init?: RequestInit): Promise<Response> {
  let last: Response | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(url, init);
    if (res.status !== 429 && res.status < 500) return res;
    last = res;
    if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 450 * (attempt + 1)));
  }
  return last ?? new Response("", { status: 503 });
}

export async function graphApiJson(res: Response, label: string): Promise<Record<string, unknown>> {
  const text = await res.text();
  let body: Record<string, unknown> = {};
  try {
    body = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    body = { raw: text.slice(0, 200) };
  }
  if (!res.ok) {
    const err = body.error && typeof body.error === "object" ? (body.error as { message?: string }) : {};
    throw new Error(`${label} ${res.status}: ${(err.message || text).slice(0, 280)}`);
  }
  return body;
}

export async function publishFacebookLive(account: LiveSocialAccount, payload: GraphFeedPayload): Promise<string> {
  const body = new URLSearchParams({ ...payload.body, access_token: account.access_token });
  const res = await fetchPublishWithRetry(payload.endpoint, { method: "POST", body, signal: AbortSignal.timeout(20_000) });
  const json = await graphApiJson(res, "Facebook");
  const id = String(json.id ?? "").trim();
  if (!id) throw new Error("Facebook did not return a post id");
  return id;
}

export async function publishInstagramLive(account: LiveSocialAccount, payload: InstagramMediaPayload): Promise<string> {
  if (!/^https:\/\//i.test(payload.imageUrl)) {
    throw new Error("Instagram needs a public HTTPS image URL");
  }
  const created = await graphApiJson(
    await fetchPublishWithRetry(payload.createEndpoint, {
      method: "POST",
      body: new URLSearchParams({
        image_url: payload.imageUrl,
        caption: payload.caption,
        access_token: account.access_token,
      }),
      signal: AbortSignal.timeout(20_000),
    }),
    "Instagram media",
  );
  const creationId = String(created.id ?? "").trim();
  if (!creationId) throw new Error("Instagram did not return a creation id");
  const published = await graphApiJson(
    await fetchPublishWithRetry(payload.publishEndpoint, {
      method: "POST",
      body: new URLSearchParams({ creation_id: creationId, access_token: account.access_token }),
      signal: AbortSignal.timeout(20_000),
    }),
    "Instagram publish",
  );
  const id = String(published.id ?? "").trim();
  if (!id) throw new Error("Instagram did not return a post id");
  return id;
}

export async function publishGbpLive(account: LiveSocialAccount, payload: GbpLocalPostPayload): Promise<string> {
  const res = await fetchPublishWithRetry(payload.endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${account.access_token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(payload.body),
    signal: AbortSignal.timeout(20_000),
  });
  const json = await graphApiJson(res, "GBP");
  const id = String(json.name ?? json.id ?? "").trim();
  if (!id) throw new Error("Google Business did not return a post id");
  return id;
}

export type LiveAutopilotPublishInput = {
  shopId: string;
  target: "facebook" | "instagram" | "google_business";
  caption: string;
  imageUrl: string;
  storefrontUrl: string;
  pageId?: string;
  igUserId?: string;
  gbpAccountId?: string;
  gbpLocationId?: string;
  accessToken: string;
};

/** Fan-out helper for OAuth-hook adapters (Meta Graph + GBP local posts). */
export async function publishAutopilotSocialIntent(input: LiveAutopilotPublishInput): Promise<string> {
  const job = composeSocialPublishJob({
    caption: input.caption,
    storefrontUrl: input.storefrontUrl,
    imageUrl: input.imageUrl,
    pageId: input.pageId,
    igUserId: input.igUserId,
    gbpAccountId: input.gbpAccountId,
    gbpLocationId: input.gbpLocationId,
  });
  const platform: PublishPlatform =
    input.target === "google_business" ? "gbp" : input.target;
  const account: LiveSocialAccount = {
    shop_id: input.shopId,
    platform,
    page_id: input.pageId ?? "",
    ig_user_id: input.igUserId ?? "",
    gbp_account_id: input.gbpAccountId ?? "",
    gbp_location_id: input.gbpLocationId ?? "",
    access_token: input.accessToken,
  };
  if (input.target === "facebook") {
    if (!account.page_id) throw new Error("Facebook page_id is required for live publish");
    return publishFacebookLive(account, job.facebook);
  }
  if (input.target === "instagram") {
    if (!account.ig_user_id) throw new Error("Instagram ig_user_id is required for live publish");
    return publishInstagramLive(account, { ...job.instagram, imageUrl: input.imageUrl });
  }
  if (!account.gbp_account_id || !account.gbp_location_id) {
    throw new Error("GBP account and location ids are required for live publish");
  }
  return publishGbpLive(account, job.gbp);
}