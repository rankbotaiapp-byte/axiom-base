import type { Metadata } from "next";
import GuidedHuntingStorefront from "@/components/guided-hunting/GuidedHuntingStorefront";
import { ShowcaseDemoChrome } from "@/components/showcase/ShowcaseDemoChrome";
import { defaultGuidedHuntingConfig } from "@/lib/axiom/guided-hunting/defaults";
import { getGuidedHuntingConfig } from "@/lib/axiom/guided-hunting/getTenantConfig";
import type { GuidedHuntingConfig } from "@/lib/axiom/guided-hunting/types";

const SLUG = "rogue-hunting-guides";

async function loadConfig(): Promise<GuidedHuntingConfig> {
  try {
    return (await getGuidedHuntingConfig(SLUG)) ?? { ...defaultGuidedHuntingConfig, tenantId: SLUG };
  } catch {
    return { ...defaultGuidedHuntingConfig, tenantId: SLUG };
  }
}

export async function generateMetadata(): Promise<Metadata> {
  const config = await loadConfig();
  return {
    title: config.seo.title,
    description: config.seo.description,
    openGraph: {
      title: config.seo.title,
      description: config.seo.description,
      images: config.hero.posterSrc ? [config.hero.posterSrc] : undefined,
      type: "website",
    },
  };
}

function StorefrontBody({
  config,
  carouselEmbed,
}: {
  config: GuidedHuntingConfig;
  carouselEmbed?: boolean;
}) {
  const { business, pricing, seo } = config;
  const digits = business.phone.replace(/\D/g, "");
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "LocalBusiness",
    name: business.name,
    description: seo.description,
    telephone: digits.length === 10 ? `+1${digits}` : `+${digits}`,
    email: business.email,
    areaServed: business.locationTags,
    makesOffer: pricing.tiers.map((tier) => ({
      "@type": "Offer",
      name: tier.name,
      description: tier.blurb,
      price: tier.price,
      priceCurrency: "USD",
    })),
  };

  return (
    <div
      style={{
        ["--font-display" as string]: '"Oswald", "Arial Narrow", sans-serif',
        ["--font-sans" as string]: 'Manrope, "Segoe UI", sans-serif',
      }}
    >
      <link
        rel="stylesheet"
        href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700&family=Oswald:wght@500;600&display=swap"
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
      />
      <GuidedHuntingStorefront initialConfig={config} carouselEmbed={carouselEmbed} />
    </div>
  );
}

export default async function RogueHuntingGuidesPage({
  searchParams,
}: {
  searchParams: Promise<{ embed?: string }>;
}) {
  const config = await loadConfig();
  const sp = await searchParams;
  const embed = sp.embed === "1";

  if (embed) {
    return <StorefrontBody config={config} carouselEmbed />;
  }

  return (
    <ShowcaseDemoChrome slug="rogue-hunting-guides">
      <StorefrontBody config={config} />
    </ShowcaseDemoChrome>
  );
}