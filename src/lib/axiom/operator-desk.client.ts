import type { OperatorDeskPayload } from "@/lib/axiom/operator-desk-types";

export async function fetchOperatorDesk(slug: string): Promise<OperatorDeskPayload> {
  const res = await fetch(`/api/shop/operator-desk?slug=${encodeURIComponent(slug.trim())}`, {
    credentials: "same-origin",
    cache: "no-store",
  });
  const body = (await res.json()) as OperatorDeskPayload & { error?: string };
  if (!res.ok) throw new Error(body.error || "Shop not found");
  return body;
}