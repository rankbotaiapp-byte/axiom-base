import type { PortfolioItem } from "@/lib/axiom/types";

type ListArg = string | { data?: string; slug?: string };
type AddArg = {
  data: {
    slug: string;
    imageUrl: string;
    caption?: string;
    tags?: string;
    employeeId?: string;
    scheduledFor?: string;
  };
};
type RemoveArg = { data: { slug: string; id: string } };

function slugFrom(input: ListArg): string {
  if (typeof input === "string") return input.trim();
  return String(input.data ?? input.slug ?? "").trim();
}

async function readJson(res: Response): Promise<Record<string, unknown>> {
  return (await res.json().catch(() => ({}))) as Record<string, unknown>;
}

export async function listShopPortfolio(input: ListArg): Promise<PortfolioItem[]> {
  const slug = slugFrom(input);
  if (!slug) return [];
  const res = await fetch(`/api/admin/portfolio?slug=${encodeURIComponent(slug)}`, {
    credentials: "include",
  });
  const json = await readJson(res);
  if (!res.ok) throw new Error(String(json.error || "Could not load the gallery"));
  return Array.isArray(json.items) ? (json.items as PortfolioItem[]) : [];
}

export async function addPortfolioItem(input: AddArg): Promise<PortfolioItem> {
  const res = await fetch("/api/admin/portfolio", {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input.data),
  });
  const json = await readJson(res);
  if (!res.ok) throw new Error(String(json.error || "Could not save that photo"));
  return json.item as PortfolioItem;
}

export async function removePortfolioItem(input: RemoveArg): Promise<{ ok: true }> {
  const res = await fetch("/api/admin/portfolio", {
    method: "DELETE",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input.data),
  });
  const json = await readJson(res);
  if (!res.ok) throw new Error(String(json.error || "Could not remove"));
  return { ok: true };
}
