import type { ReactNode } from "react";
import { LegalFooter } from "@/components/legal/LegalFooter";

/** Every tenant storefront variant carries server-rendered /privacy and /terms links. */
export default function TenantStorefrontLayout({ children }: { children: ReactNode }) {
  return (
    <>
      {children}
      <LegalFooter />
    </>
  );
}
