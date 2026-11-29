import { publicJsonError } from "@/lib/axiom/public-api-error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { handleSocialOAuthCallback } = await import("@/lib/axiom/social-oauth.server");
    return handleSocialOAuthCallback(request);
  } catch (err) {
    return publicJsonError(err, "OAuth callback failed");
  }
}
