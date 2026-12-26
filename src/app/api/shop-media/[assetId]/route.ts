import { handleShopMediaGet } from "@/lib/axiom/media-pipeline-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handleShopMediaGet(request);
}
