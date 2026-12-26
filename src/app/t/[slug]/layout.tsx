import { Suspense, type ReactNode } from "react";
import { OutreachIntroFromQuery } from "@/components/axiom/OutreachIntroFromQuery";

export default function TenantPreviewLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <Suspense fallback={null}>
        <OutreachIntroFromQuery />
      </Suspense>
      {children}
    </>
  );
}