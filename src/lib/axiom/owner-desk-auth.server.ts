import "server-only";

import { getSql } from "@/lib/db";
import { cleanShopSlug } from "./hydrate-storefront";
import { tenantAdminSessionValid } from "./tenant-admin-session.server";

export async function ownerDeskAuthorized(request: Request, slug: string): Promise<boolean> {
  const key = cleanShopSlug(slug);
  if (!key) return false;
  if (await tenantAdminSessionValid(key)) return true;
  try {
    const { userIdFromUpload } = await import("./hero-video.server");
    const userId = await userIdFromUpload(request);
    const sql = await getSql();
    const rows = await sql<{ owner_user_id: string | null }>`
      select owner_user_id from shops where slug = ${key} limit 1
    `.catch(() => []);
    return Boolean(rows[0]?.owner_user_id && rows[0].owner_user_id === userId);
  } catch {
    return false;
  }
}
