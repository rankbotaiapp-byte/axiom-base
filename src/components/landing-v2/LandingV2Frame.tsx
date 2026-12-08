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
      className="absolute inset-0 z-[80] h-full min-h-[min(72vh,880px)] w-full border-0 bg-[#050507]"
      referrerPolicy="strict-origin-when-cross-origin"
      allow="fullscreen"
    />
  );
}
