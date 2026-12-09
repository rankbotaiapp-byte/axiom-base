import type { ReactNode } from "react";
import { loadTenantAdminGate } from "@/lib/axiom/checkout-activate.server";
import { TenantAdminGate } from "@/components/admin/TenantAdminGate";

export default async function ShopAdminLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ shopSlug: string }>;
}) {
  const slug = (await params).shopSlug;
  const gate = await loadTenantAdminGate(slug);
  if (gate.hasPassword && !gate.sessionOk) {
    return <TenantAdminGate slug={gate.slug} />;
  }
  return children;
}