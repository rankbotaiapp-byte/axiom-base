import type { Metadata } from "next";
import { Suspense } from "react";
import LandingV2Frame from "@/components/landing-v2/LandingV2Frame";

export const metadata: Metadata = {
  title: "AXIOM — the 24/7 autonomous job engine for local trades",
  description:
    "Not another website builder. Axiom posts your content daily, rescues hesitating visitors with real trade tips, and texts you every booked job with the address, date and price.",
};

/** Production landing: multi-niche phone carousel, HELP SMS demo, lost-job calculator. */
export default function Home() {
  return (
    <Suspense fallback={null}>
      <LandingV2Frame />
    </Suspense>
  );
}
