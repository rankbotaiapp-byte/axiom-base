import { NextResponse } from "next/server";
import { getSql } from "@/lib/db";
import { cleanShopSlug } from "@/lib/axiom/hydrate-storefront";
import {
  readEmployeeSession,
  setEmployeeAvatar,
  updateEmployeeProfile,
} from "@/lib/axiom/employee-desk.server";
import type { Employee } from "@/lib/axiom/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function shopIdForSlug(slug: string): Promise<string | null> {
  const sql = await getSql();
  const rows = await sql<{ id: string }>`select id from shops where slug = ${cleanShopSlug(slug)} limit 1`;
  return rows[0]?.id ?? null;
}

export async function PATCH(request: Request, context: { params: Promise<{ slug: string }> }) {
  const { slug } = await context.params;
  const session = await readEmployeeSession(slug);
  if (!session?.employeeId) {
    return NextResponse.json({ ok: false, error: "Not signed in." }, { status: 401 });
  }
  const shopId = await shopIdForSlug(slug);
  if (!shopId) return NextResponse.json({ ok: true, demo: true });
  const body = (await request.json().catch(() => ({}))) as {
    displayName?: string;
    title?: string;
    bio?: string;
    phone?: string;
    smsAlertsEnabled?: boolean;
    isActive?: boolean;
    availability?: Partial<Employee["availability"]>;
    avatarUrl?: string;
  };
  await updateEmployeeProfile({
    shopId,
    employeeId: session.employeeId,
    displayName: body.displayName?.trim(),
    title: body.title?.trim(),
    bio: body.bio?.trim(),
    phone: body.phone?.trim(),
    smsAlertsEnabled: body.smsAlertsEnabled,
    isActive: body.isActive,
    availability: body.availability,
  });
  if (body.avatarUrl) {
    await setEmployeeAvatar(shopId, session.employeeId, body.avatarUrl);
  }
  return NextResponse.json({ ok: true });
}