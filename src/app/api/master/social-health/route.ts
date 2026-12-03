import { publicJsonError } from "@/lib/axiom/public-api-error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { listSocialTokenAlerts } = await import("@/lib/axiom/social-publish.server");
    const alerts = await listSocialTokenAlerts(24);
    return Response.json({ alerts });
  } catch (err) {
    return publicJsonError(err, "Could not load social token health");
  }
}