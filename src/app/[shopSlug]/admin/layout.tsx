import type { ReactNode } from "react";
import { loadTenantAdminGate } from "@/lib/axiom/checkout-activate.server";
import { TenantAdminGate } from "@/components/admin/TenantAdminGate";
import { TenantAdminSetupGate } from "@/components/admin/TenantAdminSetupGate";

export default async function ShopAdminLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ shopSlug: string }>;
}) {
  const slug = (await params).shopSlug;
  const gate = await loadTenantAdminGate(slug);
  if (gate.hasPassword) {
    return <TenantAdminGate slug={gate.slug}>{children}</TenantAdminGate>;
  }
  return <TenantAdminSetupGate slug={gate.slug} />;
}