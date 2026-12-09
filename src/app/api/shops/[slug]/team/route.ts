import { NextResponse } from "next/server";
import { loadShopEmployeesForPublic } from "@/lib/axiom/employee-desk.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ slug: string }> }) {
  const { slug } = await context.params;
  const team = await loadShopEmployeesForPublic(slug);
  return NextResponse.json({
    ok: true,
    shopId: team.shopId,
    shopName: team.shopName,
    isSample: team.isSample,
    employees: team.employees,
    portfolio: team.portfolio,
  });
}