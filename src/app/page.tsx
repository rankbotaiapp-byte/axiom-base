import type { Metadata } from "next";
import { Suspense } from "react";
import { OutreachIntroFromQuery } from "@/components/axiom/OutreachIntroFromQuery";
import { LandingCriticalOffer } from "@/components/landing-v2/LandingCriticalOffer";
import LandingV2Frame from "@/components/landing-v2/LandingV2Frame";
import { LANDING_V2_IFRAME_MIN_HEIGHT } from "@/lib/axiom/landing-frame-layout";

export const metadata: Metadata = {
  title: "AXIOM — 24/7 booking that runs on its own",
  description:
    "A self-running booking website for local trades: daily social and business ad posts, restyle via text or upload, scheduling handled, instant confirmed-job texts. $1 for 14 days—or until Axiom books your first job.",
};

type HomeProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** Production landing: SSR offer strip + multi-niche carousel iframe. */
export default async function Home({ searchParams }: HomeProps) {
  const query = await searchParams;
  return (
    <div className="landing-page-shell flex min-h-dvh w-full max-w-[100vw] flex-col overflow-x-hidden bg-[#050507] pb-[var(--landing-thumb-h,0px)] scroll-pb-[var(--landing-thumb-h,0px)] md:pb-0 md:scroll-pb-0 [--landing-thumb-h:0px] md:[--landing-thumb-h:0px] [--niche-glow:#ff7a00] [--niche-accent:#ff7a00] [--niche-wash:rgba(255,122,0,0.12)] [--niche-spot-x:46%] [--niche-spot-y:28%]">
      <Suspense fallback={null}>
        <OutreachIntroFromQuery />
      </Suspense>
      <LandingCriticalOffer query={query} />
      <div
        className="relative flex-1 overflow-x-clip overflow-y-visible"
        style={{ minHeight: LANDING_V2_IFRAME_MIN_HEIGHT }}
      >
        <Suspense
          fallback={
            <div
              className="w-full bg-[#050507]"
              style={{ minHeight: LANDING_V2_IFRAME_MIN_HEIGHT }}
              aria-hidden
            />
          }
        >
          <LandingV2Frame />
        </Suspense>
      </div>
    </div>
  );
}
