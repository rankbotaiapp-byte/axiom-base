import { handleShopMediaUpload } from "@/lib/axiom/media-pipeline-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handleShopMediaUpload(request);
}
