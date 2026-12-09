"use client";

import { Suspense, use } from "react";
import { TenantAdminDesk } from "@/components/admin/TenantAdminDesk";

export default function TenantAdminPage({
  params,
}: {
  params: Promise<{ shopSlug: string }>;
}) {
  const slug = use(params).shopSlug || "demo";
  return (
    <Suspense fallback={<main className="grid min-h-dvh place-items-center bg-[#050507]" />}>
      <TenantAdminDesk slug={slug} />
    </Suspense>
  );
}