import { LandingCriticalAskDemo } from "@/components/landing-v2/LandingCriticalAskDemo";
import {
  LandingCriticalHeroCta,
  LandingCriticalThumbCta,
} from "@/components/landing-v2/LandingCriticalThumbCta";
import { LandingIntroPlaybox } from "@/components/landing-v2/LandingIntroPlaybox";
import {
  LANDING_PROOF_MICRO,
  LANDING_PROOF_PILLARS,
  LANDING_PROOF_SUBHEAD,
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
        className="relative z-[100] w-full max-w-[100vw] shrink-0 overflow-x-hidden border-b border-white/10 bg-[#050507] pt-[max(12px,env(safe-area-inset-top))] max-md:pb-[calc(var(--landing-thumb-h,0px)+0.75rem)]"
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
                {LANDING_PROOF_SUBHEAD}
              </p>
              <p className="mx-auto mt-2 max-w-3xl text-xs leading-snug text-[#8b939c] sm:text-sm">
                {LANDING_PROOF_MICRO}
              </p>
              <div className="mt-1 flex justify-center">
                <LandingCriticalHeroCta label={ctaLabel} />
              </div>
              <div className="relative z-[1] mx-auto mt-3 w-full max-w-[300px] sm:mt-4 sm:max-w-[440px]">
                <LandingIntroPlaybox />
              </div>
              <ul className="mx-auto mt-3 grid w-full max-w-4xl gap-2 text-left sm:mt-4 sm:grid-cols-3 sm:gap-3">
                {LANDING_PROOF_PILLARS.map((pillar) => (
                  <li
                    key={pillar.title}
                    className="rounded-lg border border-white/10 bg-[#0b0d12] px-3 py-2 sm:py-3"
                  >
                    <p className="text-sm font-bold text-[#00f2fe]">{pillar.title}</p>
                    <p className="mt-1 text-xs leading-snug text-[#b6bec7] sm:text-[13px]">{pillar.body}</p>
                  </li>
                ))}
              </ul>
            </div>
            <div className="hidden shrink-0 self-start sm:ml-auto sm:block">
              <LandingCriticalAskDemo />
            </div>
          </div>
        </div>
      </header>
      <LandingCriticalThumbCta label={ctaLabel} />
    </>
  );
}