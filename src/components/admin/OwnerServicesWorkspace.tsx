"use client";

import { PriceBookCard } from "@/components/admin/PriceBookCard";
import { StorefrontStudio } from "@/components/storefront/StorefrontStudio";

export function OwnerServicesWorkspace({ slug, readonly }: { slug: string; readonly: boolean }) {
  return (
    <section className="grid max-w-full gap-4 overflow-x-hidden" data-owner-desk="services">
      <StorefrontStudio slug={slug} focus="services" />
      <PriceBookCard slug={slug} readonly={readonly} />
    </section>
  );
}
