"use client";

import { useSearchParams } from "next/navigation";

/** Full-bleed host for the exact landing-v2 document (carousel, HELP demo, calculator). */
export default function LandingV2Frame() {
  const search = useSearchParams();
  const params = new URLSearchParams(search.toString());
  params.set("criticalChrome", "1");
  const src = `/landing-v2.html?${params.toString()}`;
  return (
    <iframe
      title="AXIOM"
      src={src}
      className="fixed left-0 right-0 top-[var(--landing-critical-h,138px)] bottom-[var(--landing-thumb-h,76px)] z-[80] h-auto w-full border-0 bg-[#050507] md:bottom-0"
      referrerPolicy="strict-origin-when-cross-origin"
      allow="fullscreen"
    />
  );
}
