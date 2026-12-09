import { NextResponse } from "next/server";
import { getSql } from "@/lib/db";
import { cleanShopSlug } from "@/lib/axiom/hydrate-storefront";
import {
  addEmployeePortfolioItem,
  readEmployeeSession,
  removeEmployeePortfolioItem,
} from "@/lib/axiom/employee-desk.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function shopIdForSlug(slug: string): Promise<string | null> {
  const sql = await getSql();
  const rows = await sql<{ id: string }>`select id from shops where slug = ${cleanShopSlug(slug)} limit 1`;
  return rows[0]?.id ?? null;
}

export async function POST(request: Request, context: { params: Promise<{ slug: string }> }) {
  const { slug } = await context.params;
  const session = await readEmployeeSession(slug);
  if (!session?.employeeId) return NextResponse.json({ ok: false, error: "Not signed in." }, { status: 401 });
  const shopId = await shopIdForSlug(slug);
  if (!shopId) return NextResponse.json({ ok: true, demo: true });
  const body = (await request.json().catch(() => ({}))) as { imageUrl?: string; caption?: string };
  const imageUrl = String(body.imageUrl ?? "").trim();
  if (!imageUrl.startsWith("data:image")) {
    return NextResponse.json({ ok: false, error: "Image required." }, { status: 400 });
  }
  const item = await addEmployeePortfolioItem({
    shopId,
    employeeId: session.employeeId,
    imageUrl,
    caption: String(body.caption ?? ""),
  });
  return NextResponse.json({ ok: true, item });
}

export async function DELETE(request: Request, context: { params: Promise<{ slug: string }> }) {
  const { slug } = await context.params;
  const session = await readEmployeeSession(slug);
  if (!session?.employeeId) return NextResponse.json({ ok: false, error: "Not signed in." }, { status: 401 });
  const shopId = await shopIdForSlug(slug);
  if (!shopId) return NextResponse.json({ ok: true, demo: true });
  const url = new URL(request.url);
  const itemId = url.searchParams.get("id") || "";
  if (!itemId) return NextResponse.json({ ok: false, error: "Missing item." }, { status: 400 });
  await removeEmployeePortfolioItem(shopId, session.employeeId, itemId);
  return NextResponse.json({ ok: true });
}