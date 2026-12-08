import { publicJsonError } from "@/lib/axiom/public-api-error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { assertMasterTreasuryDesk, readMasterTreasury } = await import("@/lib/axiom/master-treasury.server");
    await assertMasterTreasuryDesk(request);
    return Response.json(await readMasterTreasury(request));
  } catch (err) {
    return publicJsonError(err, "Treasury unavailable");
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as { action?: string; amountUsd?: number };
    const { depositOperatingAccount, readMasterTreasury, assertMasterTreasuryDesk } = await import(
      "@/lib/axiom/master-treasury.server"
    );
    await assertMasterTreasuryDesk(request);
    if (body.action === "sync") {
      return Response.json(await readMasterTreasury(request));
    }
    const amountUsd = Number(body.amountUsd);
    return Response.json(await depositOperatingAccount(request, amountUsd));
  } catch (err) {
    return publicJsonError(err, "Treasury update failed");
  }
}