import "server-only";

import { revalidatePath } from "next/cache";
import { cleanShopSlug } from "./hydrate-storefront";

export async function revalidateShopStorefront(slug: string): Promise<void> {
  const key = cleanShopSlug(slug);
  if (!key) return;
  revalidatePath(`/${key}`);
  revalidatePath(`/t/${key}`);
  revalidatePath(`/${key}/admin`);
  revalidatePath(`/t/${key}/admin`);
  revalidatePath(`/${key}/book`);
}
