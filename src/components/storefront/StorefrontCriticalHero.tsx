import Image from "next/image";
import type { TenantStorefrontConfig } from "@/lib/schemas/tenant";
import { resolveStorefrontHeroPoster } from "@/lib/axiom/resolve-storefront-hero-poster";

type StorefrontCriticalHeroProps = {
  config: TenantStorefrontConfig;
  proofHeroUrl?: string | null;
};

function telHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, "")}`;
}

/** Mobile-first LCP shell — server HTML before heavy client islands hydrate. */
export function StorefrontCriticalHero({ config, proofHeroUrl }: StorefrontCriticalHeroProps) {
  const poster = resolveStorefrontHeroPoster(config, proofHeroUrl);
  const phone = config.conversion.displayPhone;
  const bookLabel = config.conversion.primaryCtaLabel || "Lock a Slot";
  const emergencyLabel = config.conversion.emergencyCtaLabel || "Photo-Quote";

  return (
    <section
      className="relative isolate min-h-[52dvh] w-full overflow-hidden bg-[#050507] md:hidden"
      aria-label={`${config.businessName} dispatch`}
      data-axiom-critical-hero
    >
      <Image
        src={poster}
        alt=""
        fill
        priority
        sizes="100vw"
        className="object-cover object-center"
      />
      <div className="absolute inset-0 bg-gradient-to-t from-[#050507] via-[#050507]/55 to-transparent" />
      <div className="relative z-10 flex min-h-[52dvh] flex-col justify-end px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-16">
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#00ffcc]">
          {config.hero.eyebrow || "Local dispatch"}
        </p>
        <h1 className="mt-2 text-3xl font-semibold leading-tight tracking-tight text-white">
          {config.businessName}
        </h1>
        <p className="mt-2 max-w-md text-sm text-white/80 line-clamp-2">{config.hero.headline}</p>
        <div className="mt-5 flex flex-col gap-2">
          <a
            id="axiom-book-cta"
            href="#book"
            className="rounded-full bg-[#00ffcc] px-5 py-3 text-center text-sm font-semibold text-[#050507]"
          >
            {bookLabel}
          </a>
          <div className="grid grid-cols-2 gap-2">
            <a
              href={telHref(phone)}
              className="rounded-full border border-white/25 px-4 py-3 text-center text-sm font-semibold text-white"
            >
              Call
            </a>
            <a
              href="#book"
              className="rounded-full border border-[#FFE500]/50 px-4 py-3 text-center text-sm font-semibold text-[#FFE500]"
            >
              {emergencyLabel}
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}