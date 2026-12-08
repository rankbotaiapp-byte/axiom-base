import { publicJsonError } from "@/lib/axiom/public-api-error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { assertMasterTreasuryDesk, readVendorRunway } = await import("@/lib/axiom/master-treasury.server");
    await assertMasterTreasuryDesk(request);
    return Response.json(await readVendorRunway(request));
  } catch (err) {
    return publicJsonError(err, "Vendor runway unavailable");
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      vendorId?: string;
      amountUsd?: number;
      action?: string;
      nextRenewalDate?: string;
    };
    const { applyVendorRunwayAction } = await import("@/lib/axiom/master-treasury.server");
    const result = await applyVendorRunwayAction(request, body);
    return Response.json({ ok: true, ...result });
  } catch (err) {
    return publicJsonError(err, "Vendor runway update failed");
  }
}