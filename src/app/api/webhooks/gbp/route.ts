import { handleGbpWebhook } from "@/lib/axiom/autopilot-engagement.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handleGbpWebhook(request);
}
