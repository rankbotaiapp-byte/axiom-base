import { LandingCriticalAskDemo } from "@/components/landing-v2/LandingCriticalAskDemo";
import { LandingCriticalThumbCta } from "@/components/landing-v2/LandingCriticalThumbCta";
import {
  resolveLandingCriticalCtaLabel,
  resolveLandingCriticalHeadline,
} from "@/lib/axiom/landing-critical-offer";

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value ?? "").trim();
}

function decodeLeadName(raw: string): string {
  if (!raw) return "";
  try {
    return decodeURIComponent(raw.replace(/\+/g, " ")).trim();
  } catch {
    return raw.trim();
  }
}

export function LandingCriticalOffer({
  query,
}: {
  query: Record<string, string | string[] | undefined>;
}) {
  const business = decodeLeadName(first(query.b) || first(query.biz) || first(query.business));
  const city = decodeLeadName(first(query.city));
  const trade = first(query.trade) || first(query.niche);
  const headline = resolveLandingCriticalHeadline({
    trade,
    businessName: business,
    city,
  });
  const ctaLabel = resolveLandingCriticalCtaLabel(business);

  return (
    <>
      <header
        data-ux-audit="landing-critical"
        className="relative z-[100] w-full shrink-0 overflow-x-hidden border-b border-white/10 bg-[#050507] pt-[max(12px,env(safe-area-inset-top))]"
      >
        <div className="mx-auto flex w-full max-w-7xl flex-col gap-3 px-4 pb-3 sm:px-6 md:py-4 pr-[max(16px,env(safe-area-inset-right))] sm:pr-[max(24px,env(safe-area-inset-right))]">
          <div className="flex w-full flex-wrap items-start justify-between gap-3 gap-y-2 sm:gap-4">
            <div className="min-w-0 flex-1 basis-full text-center sm:basis-auto">
              <h1 className="mx-auto max-w-4xl text-balance text-[1.2rem] font-extrabold leading-snug tracking-tight text-white sm:text-[1.35rem] md:text-2xl md:leading-tight">
                {headline}
              </h1>
              <p
                className="mx-auto mt-2 max-w-3xl text-pretty text-sm leading-snug text-[#b6bec7] sm:text-[15px]"
                data-ux-audit="landing-pricing"
              >
                <strong className="font-bold text-[#FFE500]">$1 for 14 days</strong>
                {business ? "" : " on your storefront"} — or until Axiom books your first real job. Then{" "}
                <strong className="text-white">$150/mo flat</strong> or{" "}
                <strong className="text-white">$1,500 lifetime</strong>. Cancel anytime in Admin Billing.
              </p>
            </div>
            <div className="shrink-0 self-start sm:ml-auto">
              <LandingCriticalAskDemo />
            </div>
          </div>
        </div>
      </header>
      <LandingCriticalThumbCta label={ctaLabel} />
    </>
  );
}