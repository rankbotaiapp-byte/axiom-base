import { assertMasterDesk } from "@/lib/axiom/business-lookup.server";
import { fallbackTreasuryHealth, readTreasuryHealth } from "@/lib/axiom/master-treasury.server";
import { publicJsonError } from "@/lib/axiom/public-api-error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  try {
    await assertMasterDesk(request);
  } catch (err) {
    const res = publicJsonError(err, "Account health unavailable");
    res.headers.set("Cache-Control", "no-store");
    return res;
  }
  try {
    const payload = await readTreasuryHealth();
    return Response.json(payload, { headers: NO_STORE });
  } catch {
    return Response.json(fallbackTreasuryHealth(), { headers: NO_STORE });
  }
}
