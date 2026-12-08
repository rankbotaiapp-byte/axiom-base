import { redirect } from "next/navigation";
import { isCheckoutSessionId } from "@/lib/axiom/onboard-success";
import { shopLaunchWizardHref } from "@/lib/axiom/launch-wizard";
import { flatSearch } from "../../search";

export const dynamic = "force-dynamic";

export default async function OnboardLaunchRedirectPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = flatSearch(await searchParams);
  const sessionId = typeof raw.session_id === "string" ? raw.session_id.trim() : "";
  if (!isCheckoutSessionId(sessionId)) {
    redirect("/onboard/success");
  }
  const { readOnboardSuccessPage } = await import("@/lib/axiom/onboard-success.server");
  const page = await readOnboardSuccessPage(sessionId);
  redirect(
    shopLaunchWizardHref(page.shopSlug, {
      sessionId,
      claimToken: page.claimToken,
      phone: page.phone,
    }),
  );
}