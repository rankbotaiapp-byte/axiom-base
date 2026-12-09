"use client";

import { Suspense, use } from "react";
import { TenantAdminDesk } from "@/components/admin/TenantAdminDesk";

export default function TAdminPage({ params }: { params: Promise<{ slug: string }> }) {
  const slug = use(params).slug || "demo";
  return (
    <Suspense fallback={<main className="grid min-h-dvh place-items-center bg-[#050507]" />}>
      <TenantAdminDesk slug={slug} />
    </Suspense>
  );
}