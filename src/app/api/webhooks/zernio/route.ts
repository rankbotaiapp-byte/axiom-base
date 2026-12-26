import { handleZernioWebhook } from "@/lib/axiom/zernio-webhook.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Zernio post / account lifecycle events — signature-verified, logged to axiom_dead_letters. */
export async function POST(request: Request) {
  return handleZernioWebhook(request);
}