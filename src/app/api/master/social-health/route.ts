import { assertMasterDesk } from "@/lib/axiom/business-lookup.server";
import { publicJsonError } from "@/lib/axiom/public-api-error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    await assertMasterDesk(request);
    const { listSocialTokenAlerts } = await import("@/lib/axiom/social-publish.server");
    const alerts = await listSocialTokenAlerts(24);
    return Response.json({ alerts });
  } catch (err) {
    return publicJsonError(err, "Could not load social token health");
  }
}