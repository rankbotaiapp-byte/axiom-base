import { NextResponse } from "next/server";
import { readEmployeeDeskSnapshot, readEmployeeSession } from "@/lib/axiom/employee-desk.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ slug: string }> }) {
  const { slug } = await context.params;
  const session = await readEmployeeSession(slug);
  if (!session?.employeeId) {
    return NextResponse.json({ ok: false, error: "Not signed in to station." }, { status: 401 });
  }
  const snapshot = await readEmployeeDeskSnapshot(slug, session.employeeId);
  if (!snapshot) return NextResponse.json({ ok: false, error: "Station unavailable." }, { status: 404 });
  return NextResponse.json({ ok: true, snapshot });
}