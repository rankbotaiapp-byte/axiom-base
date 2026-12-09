import type { ReactNode } from "react";
import { loadTenantAdminGate } from "@/lib/axiom/checkout-activate.server";
import { TenantAdminGate } from "@/components/admin/TenantAdminGate";

export default async function TenantTAdminLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ slug: string }>;
}) {
  const slug = (await params).slug;
  const gate = await loadTenantAdminGate(slug);
  if (gate.hasPassword && !gate.sessionOk) {
    return <TenantAdminGate slug={gate.slug} />;
  }
  return children;
}