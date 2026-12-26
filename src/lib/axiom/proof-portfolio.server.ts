import "server-only";

import { createHash } from "node:crypto";
import { getSql, type Sql } from "@/lib/db";
import { newId } from "@/lib/utils";
import { cleanShopSlug } from "./hydrate-storefront";
import { pacificPublishDay } from "./autopilot-publish";
import { parseProofScheduleDay, rankOwnerProofPhotos, type ProofScheduleItem } from "./proof-schedule";
import { assertProofPhotoBytes } from "./proof-bytes";
import type { PortfolioItem } from "./types";

const DATA_URL = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/;

export type PersistProofInput = {
  shopId: string;
  slug: string;
  employeeId?: string | null;
  bytes?: Uint8Array;
  imageUrl?: string;
  caption?: string;
  scheduledFor?: unknown;
  takenAt?: Date;
};

function clipCaption(value: string | undefined): string {
  return String(value ?? "").trim().replace(/\s+/g, " ").slice(0, 200);
}

function decodeDataUrl(imageUrl: string): Uint8Array | null {
  const match = DATA_URL.exec(imageUrl.trim());
  if (!match?.[2]) return null;
  return Uint8Array.from(Buffer.from(match[2].replace(/\s+/g, ""), "base64"));
}

function hashBytes(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

async function shopRow(sql: Sql, slug: string): Promise<{ id: string; slug: string } | null> {
  const key = cleanShopSlug(slug);
  if (!key) return null;
  const rows = await sql<{ id: string; slug: string }>`
    select id, slug from shops where slug = ${key} limit 1
  `.catch(() => [] as { id: string; slug: string }[]);
  return rows[0] ?? null;
}

export async function shopBySlug(slug: string): Promise<{ id: string; slug: string } | null> {
  return shopRow(await getSql(), slug);
}

export async function shopById(shopId: string): Promise<{ id: string; slug: string } | null> {
  const sql = await getSql();
  const rows = await sql<{ id: string; slug: string }>`
    select id, slug from shops where id = ${shopId} limit 1
  `.catch(() => [] as { id: string; slug: string }[]);
  return rows[0] ?? null;
}

async function ensureStaffId(sql: Sql, shopId: string, preferred?: string | null): Promise<string | null> {
  const wanted = String(preferred ?? "").trim();
  if (wanted) {
    const found = await sql<{ id: string }>`
      select id from employees where id = ${wanted} and shop_id = ${shopId} limit 1
    `.catch(() => [] as { id: string }[]);
    if (found[0]?.id) return found[0].id;
  }
  const staff = await sql<{ id: string }>`
    select id from employees where shop_id = ${shopId} order by created_at asc limit 1
  `.catch(() => [] as { id: string }[]);
  if (staff[0]?.id) return staff[0].id;
  const id = newId("emp");
  try {
    await sql`
      insert into employees (id, shop_id, display_name, title)
      values (${id}, ${shopId}, ${"Owner"}, ${"Owner"})
    `;
    return id;
  } catch {
    return null;
  }
}

async function storeProofBytes(slug: string, bytes: Uint8Array): Promise<string> {
  const { enhanceJobPhoto } = await import("./cinematic-enhance.server");
  const { uploadPreparedWebpToStorage } = await import("./storefront-layout.server");
  const enhanced = await enhanceJobPhoto(bytes);
  const stored = await uploadPreparedWebpToStorage(slug, enhanced.webp, "proof");
  if (stored?.url) return stored.url;
  throw new Error("Proof storage is unavailable");
}

function usableStoredUrl(imageUrl: string): boolean {
  const value = imageUrl.trim();
  if (!value || value.startsWith("data:image")) return false;
  if (value.startsWith("/api/shop-media/") || value.startsWith("/media/") || value.startsWith("/layout/")) return true;
  return /^https:\/\//i.test(value);
}

async function findDuplicateProof(
  sql: Sql,
  shopId: string,
  contentHash: string,
): Promise<PortfolioItem | null> {
  if (!contentHash) return null;
  const rows = await sql<{
    id: string;
    employee_id: string | null;
    image_url: string;
    caption: string;
    status: string | null;
  }>`
    select id, employee_id, image_url, caption, status
    from portfolio_items
    where shop_id = ${shopId} and content_hash = ${contentHash}
    order by created_at desc
    limit 1
  `.catch(() => []);
  const row = rows[0];
  if (!row) return null;
  return {
    id: row.id,
    employeeId: row.employee_id ?? "",
    imageUrl: row.image_url,
    caption: row.caption,
    status: (row.status as PortfolioItem["status"]) || "pending",
  };
}

export async function persistPortfolioProof(input: PersistProofInput): Promise<PortfolioItem> {
  const sql = await getSql();
  const caption = clipCaption(input.caption);
  const today = pacificPublishDay();
  const scheduledFor = parseProofScheduleDay(input.scheduledFor, today);
  const takenAt = input.takenAt ?? new Date();
  let imageUrl = String(input.imageUrl ?? "").trim();
  let bytes = input.bytes;
  if (!bytes && imageUrl.startsWith("data:image")) {
    bytes = decodeDataUrl(imageUrl) ?? undefined;
    imageUrl = "";
  }
  let contentHash = "";
  if (bytes && bytes.byteLength > 0) {
    assertProofPhotoBytes(bytes);
    contentHash = hashBytes(bytes);
    const duplicate = await findDuplicateProof(sql, input.shopId, contentHash);
    if (duplicate) return duplicate;
    imageUrl = await storeProofBytes(input.slug, bytes);
  }
  if (!usableStoredUrl(imageUrl)) throw new Error("Image required.");
  if (bytes && bytes.byteLength > 0) {
    const { assertOwnerProofCaptionGrounded } = await import("./owner-proof-grounding.server");
    await assertOwnerProofCaptionGrounded({
      bytes,
      caption: caption || String(input.caption ?? ""),
      ownerNote: clipCaption(input.caption) || caption,
    });
  }
  const employeeId = await ensureStaffId(sql, input.shopId, input.employeeId);
  const id = newId("pf");
  try {
    await sql`
      insert into portfolio_items (
        id, shop_id, employee_id, image_url, caption, status, slot, taken_at, scheduled_for, content_hash
      ) values (
        ${id}, ${input.shopId}, ${employeeId}, ${imageUrl}, ${caption}, ${"pending"}, ${"proof"},
        ${takenAt.toISOString()}, ${scheduledFor}, ${contentHash || null}
      )
    `;
  } catch {
    await sql`
      insert into portfolio_items (id, shop_id, employee_id, image_url, caption, status)
      values (${id}, ${input.shopId}, ${employeeId}, ${imageUrl}, ${caption}, ${"pending"})
    `;
  }
  await queueSimulatedProofPost({
    shopId: input.shopId,
    stillUrl: imageUrl,
    caption: caption || "On the job",
  }).catch(() => undefined);
  return {
    id,
    employeeId: employeeId ?? "",
    imageUrl,
    caption,
    status: "pending",
  };
}

export async function listShopPortfolioRows(slug: string): Promise<PortfolioItem[]> {
  const shop = await shopBySlug(slug);
  if (!shop) return [];
  const sql = await getSql();
  const rows = await sql<{
    id: string;
    employee_id: string | null;
    image_url: string;
    caption: string;
    status: string | null;
  }>`
    select id, employee_id, image_url, caption, status
    from portfolio_items
    where shop_id = ${shop.id}
    order by created_at desc
    limit 60
  `.catch(() => []);
  return rows.map((row) => ({
    id: row.id,
    employeeId: row.employee_id ?? "",
    imageUrl: row.image_url,
    caption: row.caption,
    status: (row.status as PortfolioItem["status"]) || "approved",
  }));
}

export async function removeShopPortfolioItem(slug: string, itemId: string): Promise<void> {
  const shop = await shopBySlug(slug);
  if (!shop || !itemId.trim()) return;
  const sql = await getSql();
  await sql`
    delete from portfolio_items where id = ${itemId.trim()} and shop_id = ${shop.id}
  `.catch(() => undefined);
}

export async function loadRankedOwnerProofs(
  shopId: string,
  targetDay: string,
  now = Date.now(),
): Promise<string[]> {
  const sql = await getSql();
  type Row = {
    image_url: string;
    scheduled_for: string | Date | null;
    taken_at: string | Date | null;
    created_at: string | Date | null;
    used_at: string | Date | null;
  };
  const rows = await sql<Row>`
    select image_url, scheduled_for, taken_at, created_at, used_at
    from portfolio_items
    where shop_id = ${shopId}
    order by created_at desc
    limit 48
  `.catch(async () => {
    return sql<Row>`
      select image_url, null as scheduled_for, null as taken_at, created_at, null as used_at
      from portfolio_items
      where shop_id = ${shopId}
      order by created_at desc
      limit 48
    `.catch(() => [] as Row[]);
  });
  const items: ProofScheduleItem[] = rows.map((row) => ({
    url: row.image_url,
    scheduledFor: row.scheduled_for,
    takenAt: row.taken_at,
    createdAt: row.created_at,
    usedAt: row.used_at,
  }));
  return rankOwnerProofPhotos(items, targetDay, now);
}

export async function stampPortfolioUsed(shopId: string, stillUrl: string): Promise<void> {
  const url = stillUrl.trim();
  if (!shopId || !url) return;
  const sql = await getSql();
  await sql`
    update portfolio_items
    set used_at = now()
    where shop_id = ${shopId} and image_url = ${url} and used_at is null
  `.catch(() => undefined);
}

export async function queueSimulatedProofPost(input: {
  shopId: string;
  stillUrl: string;
  caption: string;
}): Promise<{ id: string; status: string }> {
  const sql = await getSql();
  const existing = await sql<{ id: string; status: string }>`
    select id, status from shop_social_posts
    where shop_id = ${input.shopId} and asset_id = ${input.stillUrl}
      and status in ('pending_approval', 'approved', 'queued')
    order by created_at desc
    limit 1
  `.catch(() => [] as { id: string; status: string }[]);
  if (existing[0]) return existing[0];
  const id = newId("soc");
  const token = newId("tok");
  try {
    await sql`
      insert into shop_social_posts (
        id, shop_id, asset_id, caption, channels, status, last_error, approval_token, created_at
      ) values (
        ${id},
        ${input.shopId},
        ${input.stillUrl},
        ${input.caption},
        ${JSON.stringify(["facebook", "instagram", "gbp"])},
        ${"pending_approval"},
        ${"awaiting_owner_approval"},
        ${token},
        now()
      )
    `;
  } catch {
    await sql`
      insert into shop_social_posts (id, shop_id, asset_id, caption, channels, status, last_error, created_at)
      values (
        ${id},
        ${input.shopId},
        ${input.stillUrl},
        ${input.caption},
        ${JSON.stringify(["facebook", "instagram", "gbp"])},
        ${"pending_approval"},
        ${"awaiting_owner_approval"},
        now()
      )
    `;
  }
  return { id, status: "pending_approval" };
}
