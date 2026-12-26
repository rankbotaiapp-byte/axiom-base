import { assertMasterDesk } from "@/lib/axiom/business-lookup.server";
import { MASTER_OWNER_ID } from "@/lib/axiom/master-owner";
import { bulkImportRouteError } from "@/lib/axiom/bulk-import-route-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    await assertMasterDesk(request);
    const body = (await request.json().catch(() => ({}))) as { csv?: unknown };
    const csv = typeof body.csv === "string" ? body.csv : "";
    if (!csv.trim()) {
      return Response.json({ ok: false, error: "Paste or upload a spreadsheet file first." }, { status: 400 });
    }
    const { importBulkLeadsForDesk } = await import("@/lib/axiom/bulk-import.server");
    const result = await importBulkLeadsForDesk(MASTER_OWNER_ID, { csv, leads: [] });
    return Response.json({ ok: true, result });
  } catch (err) {
    return bulkImportRouteError(err);
  }
}