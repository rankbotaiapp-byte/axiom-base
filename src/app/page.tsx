import type { Metadata } from "next";
import { Suspense } from "react";
import { LandingCriticalOffer } from "@/components/landing-v2/LandingCriticalOffer";
import LandingV2Frame from "@/components/landing-v2/LandingV2Frame";

export const metadata: Metadata = {
  title: "AXIOM — the 24/7 autonomous job engine for local trades",
  description:
    "Not another website builder. Axiom posts your content daily, rescues hesitating visitors with real trade tips, and texts you every booked job with the address, date and price.",
};

type HomeProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** Production landing: SSR offer strip + multi-niche carousel iframe. */
export default async function Home({ searchParams }: HomeProps) {
  const query = await searchParams;
  return (
    <div className="min-h-dvh bg-[#050507] [--landing-critical-h:138px] [--landing-thumb-h:76px] md:[--landing-critical-h:124px] md:[--landing-thumb-h:0px]">
      <LandingCriticalOffer query={query} />
      <Suspense fallback={null}>
        <LandingV2Frame />
      </Suspense>
    </div>
  );
}
