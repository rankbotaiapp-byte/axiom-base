import { publicJsonError } from "@/lib/axiom/public-api-error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    const { handleMasterCopilot } = await import("@/lib/axiom/master-copilot.server");
    return Response.json(await handleMasterCopilot(request));
  } catch (err) {
    return publicJsonError(err, "Internal server error");
  }
}
