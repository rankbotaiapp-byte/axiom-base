"use client";

import { StorefrontStudio } from "@/components/storefront/StorefrontStudio";

export function OwnerHeroWorkspace({ slug }: { slug: string }) {
  return (
    <section className="grid max-w-full gap-4 overflow-x-hidden" data-owner-desk="hero">
      <p className="text-sm text-white/60">Swap the hero still or loop, then check the mobile frame before you publish.</p>
      <div className="mx-auto w-full max-w-[390px] overflow-hidden rounded-[28px] border border-[#00f2fe]/25 bg-black/40 p-2">
        <p className="px-2 pb-2 font-mono text-[9px] uppercase tracking-[0.16em] text-[#00f2fe]">Mobile framing</p>
        <StorefrontStudio slug={slug} focus="hero" previewOnly />
      </div>
      <StorefrontStudio slug={slug} focus="hero" />
    </section>
  );
}
