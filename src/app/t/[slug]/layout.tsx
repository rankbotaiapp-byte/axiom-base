import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { LegalFooter } from "@/components/legal/LegalFooter";
import { isPlaceholderTenantRouteParam } from "@/lib/axiom/tenant-route-slug";

/** Every tenant storefront variant carries server-rendered /privacy and /terms links. */
export default async function TenantStorefrontLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  if (isPlaceholderTenantRouteParam(slug)) {
    redirect("/");
  }
  return (
    <>
      {children}
      <LegalFooter />
    </>
  );
}