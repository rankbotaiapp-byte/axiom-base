import type { Metadata } from "next";
import { OnboardSuccessClient } from "@/components/onboard/OnboardSuccessClient";
import { isCheckoutSessionId } from "@/lib/axiom/onboard-success";
import { flatSearch } from "../../search";

export const metadata: Metadata = {
  title: "Launch your shop desk — Axiom",
  robots: { index: false },
};

export const dynamic = "force-dynamic";

function sessionFromSearch(raw: Record<string, unknown>): string | null {
  const id = typeof raw.session_id === "string" ? raw.session_id.trim() : "";
  return isCheckoutSessionId(id) ? id : null;
}

export default async function OnboardSuccessPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sessionId = sessionFromSearch(flatSearch(await searchParams));
  return <OnboardSuccessClient sessionId={sessionId} />;
}