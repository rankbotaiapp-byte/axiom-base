import { LandingCriticalThumbCta } from "@/components/landing-v2/LandingCriticalThumbCta";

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
  const headline = business
    ? `${business}${city ? ` · ${city}` : ""} — bookings while you are on the truck`
    : "Never miss another emergency call — Axiom books while you work";
  const ctaLabel = business ? `Claim ${business} for $1` : "Unlock for $1 — 14 days";

  return (
    <>
      <header
        data-ux-audit="landing-critical"
        className="relative z-[100] border-b border-white/10 bg-[#050507] px-4 pb-3 pt-[max(12px,env(safe-area-inset-top))] md:px-6 md:py-4"
      >
        <h1 className="max-w-xl text-[1.35rem] font-extrabold leading-tight tracking-tight text-white md:max-w-3xl md:text-2xl">
          {headline}
        </h1>
        <p className="mt-2 max-w-xl text-sm leading-snug text-[#b6bec7] md:text-[15px]" data-ux-audit="landing-pricing">
          <strong className="font-bold text-[#FFE500]">$1 for 14 days</strong>
          {business ? "" : " on your storefront"} — or until Axiom books your first real job. Then{" "}
          <strong className="text-white">$150/mo flat</strong> or <strong className="text-white">$1,500 lifetime</strong>.
          Cancel anytime in Admin Billing.
        </p>
      </header>
      <LandingCriticalThumbCta label={ctaLabel} />
    </>
  );
}