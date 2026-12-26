import { NextResponse } from "next/server";
import { getSql } from "@/lib/db";
import { cleanShopSlug } from "@/lib/axiom/hydrate-storefront";
import {
  readEmployeeSession,
  removeEmployeePortfolioItem,
} from "@/lib/axiom/employee-desk.server";
import { persistPortfolioProof } from "@/lib/axiom/proof-portfolio.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function shopForSlug(slug: string): Promise<{ id: string; slug: string } | null> {
  const sql = await getSql();
  const key = cleanShopSlug(slug);
  const rows = await sql<{ id: string; slug: string }>`
    select id, slug from shops where slug = ${key} limit 1
  `;
  return rows[0] ?? null;
}

function decodeDataUrl(imageUrl: string): Uint8Array | null {
  const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(imageUrl.trim());
  if (!match?.[2]) return null;
  return Uint8Array.from(Buffer.from(match[2].replace(/\s+/g, ""), "base64"));
}

export async function POST(request: Request, context: { params: Promise<{ slug: string }> }) {
  const { slug } = await context.params;
  const session = await readEmployeeSession(slug);
  if (!session?.employeeId) return NextResponse.json({ ok: false, error: "Not signed in." }, { status: 401 });
  const shop = await shopForSlug(slug);
  if (!shop) return NextResponse.json({ ok: true, demo: true });

  const contentType = request.headers.get("content-type") || "";
  let caption = "";
  let scheduledFor: unknown = "today";
  let bytes: Uint8Array | undefined;
  let imageUrl = "";

  if (contentType.includes("multipart/form-data")) {
    const form = await request.formData();
    caption = String(form.get("caption") ?? "");
    scheduledFor = form.get("scheduledFor") ?? form.get("day") ?? "today";
    const file = form.get("image") ?? form.get("file");
    if (file instanceof File) bytes = new Uint8Array(await file.arrayBuffer());
  } else {
    const body = (await request.json().catch(() => ({}))) as {
      imageUrl?: string;
      caption?: string;
      scheduledFor?: string;
    };
    caption = String(body.caption ?? "");
    scheduledFor = body.scheduledFor ?? "today";
    imageUrl = String(body.imageUrl ?? "").trim();
    if (imageUrl.startsWith("data:image")) bytes = decodeDataUrl(imageUrl) ?? undefined;
  }

  if (!bytes && !imageUrl) {
    return NextResponse.json({ ok: false, error: "Image required." }, { status: 400 });
  }

  if (bytes?.byteLength) {
    const { assertProofPhotoBytes } = await import("@/lib/axiom/proof-bytes");
    const { normalizeProofPhotoBytes } = await import("@/lib/axiom/proof-upload.server");
    try {
      assertProofPhotoBytes(bytes);
      bytes = await normalizeProofPhotoBytes(bytes);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Upload a JPEG, PNG, WebP, or HEIC photo";
      return NextResponse.json({ ok: false, error: message }, { status: 400 });
    }
  }

  try {
    const item = await persistPortfolioProof({
      shopId: shop.id,
      slug: shop.slug,
      employeeId: session.employeeId,
      bytes,
      imageUrl: bytes ? undefined : imageUrl,
      caption,
      scheduledFor,
    });
    return NextResponse.json({ ok: true, item });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Upload failed.";
    return NextResponse.json({ ok: false, error: message }, { status: 400 });
  }
}

export async function DELETE(request: Request, context: { params: Promise<{ slug: string }> }) {
  const { slug } = await context.params;
  const session = await readEmployeeSession(slug);
  if (!session?.employeeId) return NextResponse.json({ ok: false, error: "Not signed in." }, { status: 401 });
  const shop = await shopForSlug(slug);
  if (!shop) return NextResponse.json({ ok: true, demo: true });
  const url = new URL(request.url);
  const itemId = url.searchParams.get("id") || "";
  if (!itemId) return NextResponse.json({ ok: false, error: "Missing item." }, { status: 400 });
  await removeEmployeePortfolioItem(shop.id, session.employeeId, itemId);
  return NextResponse.json({ ok: true });
}
