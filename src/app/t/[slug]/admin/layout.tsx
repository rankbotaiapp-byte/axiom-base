import type { ReactNode } from "react";
import { loadTenantAdminGate } from "@/lib/axiom/checkout-activate.server";
import { TenantAdminGate } from "@/components/admin/TenantAdminGate";
import { TenantAdminSetupGate } from "@/components/admin/TenantAdminSetupGate";
import { TenantStorefrontNotFound } from "@/components/tenant/TenantStorefrontNotFound";
import { loadOperatorDeskSnapshot } from "@/lib/axiom/operator-data.server";
import { cleanTenantRouteSlug } from "@/lib/axiom/tenant-route-slug";
import { redirect } from "next/navigation";

export default async function TenantTAdminLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ slug: string }>;
}) {
  const raw = (await params).slug;
  const key = cleanTenantRouteSlug(raw);
  if (!key) redirect("/");
  const desk = await loadOperatorDeskSnapshot(key);
  if (!desk) return <TenantStorefrontNotFound />;
  const gate = await loadTenantAdminGate(key);
  if (gate.hasPassword) {
    return <TenantAdminGate slug={gate.slug}>{children}</TenantAdminGate>;
  }
  return <TenantAdminSetupGate slug={gate.slug} />;
}