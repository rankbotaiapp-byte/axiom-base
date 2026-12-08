import type { Metadata } from "next";
import { LaunchWizard } from "@/components/onboard/LaunchWizard";
import { cleanShopSlug } from "@/lib/axiom/hydrate-storefront";
import { shopAdminHref } from "@/lib/axiom/onboard-success";
import type { LaunchWizardStep } from "@/lib/axiom/launch-wizard";
import { loadTenantStorefrontConfig } from "@/lib/storefront/load-tenant-config";

type PageProps = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value ?? "").trim();
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const slug = cleanShopSlug((await params).slug);
  return { title: slug ? `Launch · ${slug}` : "Axiom launch" };
}

export default async function LaunchWizardPage({ params, searchParams }: PageProps) {
  const slug = cleanShopSlug((await params).slug) || "shop";
  const query = await searchParams;
  const desk = await import("@/lib/axiom/storefront-unlock.server")
    .then((mod) => mod.readStorefrontDesk(slug))
    .catch(() => null);
  const day1 = await import("@/lib/axiom/sprint2-dispatch.server")
    .then((mod) => mod.loadDay1Onboarding(slug))
    .catch(() => null);
  const loaded = await loadTenantStorefrontConfig(slug).catch(() => ({ status: "missing" as const }));
  const businessName =
    desk?.businessName ||
    day1?.name ||
    (loaded.status === "ok" ? loaded.config.businessName : "") ||
    slug.replace(/-/g, " ");
  const stepRaw = first(query.step);
  const initialStep: LaunchWizardStep =
    stepRaw === "gbp" || stepRaw === "social" || stepRaw === "phone" ? stepRaw : "phone";
  const claim = first(query.claim);
  const adminHref = shopAdminHref(slug, claim);
  const socialHref = `/${encodeURIComponent(slug)}/admin/autopilot`;
  const prefillPhone = first(query.phone) || day1?.owner_phone || day1?.notify_phone || "";
  const trialLocked = (desk?.planStatus ?? "none") !== "active";

  if (day1?.onboarding_completed_at) {
    const { redirect } = await import("next/navigation");
    redirect(adminHref);
  }

  return (
    <main className="min-h-dvh bg-[#050507] px-4 py-10 text-[#f4f7fb] sm:px-6">
      <LaunchWizard
        slug={slug}
        businessName={businessName}
        niche={day1?.niche || desk?.niche || ""}
        initialPhone={prefillPhone}
        adminHref={adminHref}
        socialHref={socialHref}
        trialLocked={trialLocked}
        initialStep={initialStep}
      />
    </main>
  );
}