import { NextResponse } from "next/server";
import { getSql } from "@/lib/db";
import { cleanShopSlug } from "@/lib/axiom/hydrate-storefront";
import {
  clearEmployeeSession,
  readEmployeeSession,
  setEmployeeSession,
} from "@/lib/axiom/employee-desk.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ slug: string }> }) {
  const { slug } = await context.params;
  const session = await readEmployeeSession(slug);
  return NextResponse.json({ ok: true, session });
}

export async function POST(request: Request, context: { params: Promise<{ slug: string }> }) {
  const { slug } = await context.params;
  const key = cleanShopSlug(slug);
  const body = (await request.json().catch(() => ({}))) as { employeeId?: string; inviteToken?: string };
  const employeeId = String(body.employeeId ?? "").trim();
  if (!employeeId) {
    return NextResponse.json({ ok: false, error: "Pick your profile." }, { status: 400 });
  }
  const sql = await getSql();
  const shops = await sql<{ id: string }>`select id from shops where slug = ${key} limit 1`;
  const shopId = shops[0]?.id;
  if (!shopId) {
    await setEmployeeSession(key, employeeId);
    return NextResponse.json({ ok: true, demo: true });
  }
  const token = String(body.inviteToken ?? "").trim();
  const rows = await sql<{ id: string }>`
    select id from employees
    where shop_id = ${shopId} and id = ${employeeId}
      and (${token} = '' or invite_token = ${token})
    limit 1
  `;
  if (!rows[0] && !token) {
    const any = await sql<{ id: string }>`
      select id from employees where shop_id = ${shopId} and id = ${employeeId} limit 1
    `;
    if (!any[0]) return NextResponse.json({ ok: false, error: "Unknown team member." }, { status: 404 });
  }
  if (token && !rows[0]) {
    return NextResponse.json({ ok: false, error: "Invite link did not match." }, { status: 403 });
  }
  await setEmployeeSession(key, employeeId);
  return NextResponse.json({ ok: true });
}

export async function DELETE() {
  await clearEmployeeSession();
  return NextResponse.json({ ok: true });
}