import type { Metadata } from "next";
import { notFound, permanentRedirect, redirect } from "next/navigation";
import { after } from "next/server";
import { BarberOutreachLive } from "@/components/barber/barber-outreach-live";
import { TattooOutreachLive } from "@/components/tattoo/tattoo-outreach-live";
import { BeautySalonOutreachLive } from "@/components/beauty-salon/beauty-salon-outreach-live";
import { ElectricianOutreachLive } from "@/components/electrician/electrician-outreach-landing";
import { AutoRepairOutreachLive } from "@/components/auto-repair/auto-repair-outreach-landing";
import { FishingGuideOutreachLive } from "@/components/fishing-guide/fishing-guide-outreach-landing";
import { HuntingGuideOutreachLive } from "@/components/hunting-guide/hunting-guide-outreach-landing";
import { HvacOutreachLive } from "@/components/hvac/hvac-outreach-landing";
import { StorefrontCriticalHero } from "@/components/storefront/StorefrontCriticalHero";
import { StorefrontRenderer } from "@/components/storefront/StorefrontRenderer";
import { featuredDemo, featuredShowcase } from "@/lib/axiom-landing/featured-demos";
import { showcaseSrc } from "@/lib/axiom-landing/showcase";
import { readStorefrontDesk } from "@/lib/axiom/storefront-unlock.server";
import type { UnlockPhase } from "@/lib/axiom/hydrate-storefront";
import { TenantStorefrontSchema } from "@/lib/schemas/tenant";
import { loadTenantStorefrontConfig } from "@/lib/storefront/load-tenant-config";
import { themeKeyFromSearch } from "@/lib/axiom/lifecycle";
import { isBarberCampaign } from "@/lib/axiom/barber-outreach";
import { isTattooCampaign } from "@/lib/axiom/tattoo-outreach";
import { isBeautySalonCampaign } from "@/lib/axiom/beauty-salon-outreach";
import { DEFAULT_ELECTRICIAN_OUTREACH, isElectricalCampaign } from "@/lib/axiom/electrician-outreach";
import { isAutoRepairCampaign } from "@/lib/axiom/auto-repair-outreach";
import { isFishingGuideCampaign } from "@/lib/axiom/fishing-guide-outreach";
import { isHuntingGuideCampaign } from "@/lib/axiom/hunting-guide-outreach";
import { isHvacCampaign } from "@/lib/axiom/hvac-outreach";
import { showcaseTheme } from "@/lib/axiom/outreach-desk";
import { emptyOutreachTenant, isPlumbingCampaign } from "@/lib/axiom/plumber-outreach";
import { loadShopProofSlots } from "@/lib/axiom/shop-proof-slots.server";
import { loadPreloadedLeadStorefront } from "@/lib/axiom/preloaded-storefront.server";
import { resolveProofGalleryNiche } from "@/lib/axiom/proof-gallery-niche";
import { loadShopEmployeesForPublic } from "@/lib/axiom/employee-desk.server";
import { cleanTenantRouteSlug } from "@/lib/axiom/tenant-route-slug";
import { parseStorefrontAttribution } from "@/lib/axiom/storefront-attribution";

type PageProps = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function flag(value: string | string[] | undefined): boolean {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw === "1" || raw === "true";
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const loaded = await loadTenantStorefrontConfig(slug);
  if (loaded.status === "ok") {
    const parsed = TenantStorefrontSchema.safeParse(loaded.config);
    if (parsed.success) {
      return {
        title: `${parsed.data.businessName} · Axiom`,
        description: parsed.data.hero.subheadline,
      };
    }
  }
  const demo = featuredDemo(slug);
  if (!demo) return {};
  return { title: `${demo.name} · Axiom`, description: demo.blurb };
}

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value ?? "").trim();
}

/** Outreach links (`?lead=` / `?b=` / `?src=trickle`) feed the /master Live Interaction Feed. */
function recordDemoVisit(slug: string, query: Record<string, string | string[] | undefined>): void {
  // Daily Cockpit emails link /t/{slug}?niche=&greet=1, so greet=1 also counts as a preview open.
  const leadId =
    first(query.lead) || first(query.b) || (first(query.src) === "trickle" || first(query.greet) === "1" ? slug : "");
  if (!leadId) return;
  after(async () => {
    try {
      const { recordInteractionForLead } = await import("@/lib/axiom/outreach-live-optimizer.server");
      await recordInteractionForLead({
        leadId: leadId.slice(0, 120),
        eventType: "clicked_demo",
        channel: "web",
        variantKey: first(query.v).slice(0, 40),
        payloadSnippet: `/t/${slug}`,
        dedupeMinutes: 30,
      });
    } catch {
      /* feed is best-effort */
    }
  });
}

/**
 * Unclaimed dataset leads have no tenant config yet: send /t/{slug} (the outreach CTA)
 * to that lead's personalized preview, which shows its Axiom-upgraded hero.
 */
async function leadPreviewTarget(slug: string, query: Record<string, string | string[] | undefined>): Promise<string | null> {
  try {
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    const rows = await sql<{ id: string; business_name: string; trade_type: string; niche: string; county: string; city: string; contact_phone: string }>`
      select id, business_name, coalesce(trade_type, '') as trade_type, coalesce(niche, '') as niche,
             coalesce(county, '') as county, coalesce(city, '') as city, coalesce(contact_phone, '') as contact_phone
      from preloaded_leads where lead_slug = ${slug} limit 1
    `;
    const lead = rows[0];
    if (!lead) return null;
    const { outreachDestination, sameOriginPreviewPath } = await import("@/lib/axiom/preview-link");
    const built = outreachDestination("https://rankbotapp.com", {
      businessName: lead.business_name,
      tradeType: first(query.niche) || lead.niche || lead.trade_type,
      county: lead.county,
      leadSlug: slug,
      leadId: lead.id,
      city: lead.city,
      phone: lead.contact_phone,
      greet: first(query.greet) === "1",
    });
    const path = sameOriginPreviewPath(built, slug);
    if (!path) return null;
    if (first(query.greet) === "1" && !/[?&]greet=/.test(path)) {
      return `${path}${path.includes("?") ? "&" : "?"}greet=1`;
    }
    return path;
  } catch {
    return null;
  }
}

export default async function TenantStorefrontPage({ params, searchParams }: PageProps) {
  const { slug: rawSlug } = await params;
  const slug = cleanTenantRouteSlug(rawSlug) ?? rawSlug;
  const query = await searchParams;
  const { resolveCanonicalSlugFromAlias } = await import("@/lib/axiom/custom-domain.server");
  const canonicalSlug = await resolveCanonicalSlugFromAlias(slug);
  if (canonicalSlug && canonicalSlug !== slug.trim().toLowerCase()) {
    const qs = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      const v = Array.isArray(value) ? value[0] : value;
      if (v != null && String(v).length) qs.set(key, String(v));
    }
    const suffix = qs.toString();
    permanentRedirect(`/t/${canonicalSlug}${suffix ? `?${suffix}` : ""}`);
  }
  recordDemoVisit(slug, query);
  const niche = first(query.niche).toLowerCase();
  const electricalPreview = niche === "electrical" || isElectricalCampaign(slug);
  const hvacPreview = niche === "hvac" || isHvacCampaign(slug);
  const autoRepairPreview = niche === "auto_repair" || isAutoRepairCampaign(slug) || isAutoRepairCampaign(niche);
  const fishingGuidePreview =
    niche === "fishing_guide" || isFishingGuideCampaign(slug) || isFishingGuideCampaign(niche);
  const huntingGuidePreview =
    niche === "hunting_guide" || isHuntingGuideCampaign(slug) || isHuntingGuideCampaign(niche);
  const barberPreview = niche === "barber" || isBarberCampaign(slug) || isBarberCampaign(niche);
  const tattooPreview = niche === "tattoo" || isTattooCampaign(slug) || isTattooCampaign(niche);
  const beautySalonPreview =
    niche === "beauty_salon" || isBeautySalonCampaign(slug) || isBeautySalonCampaign(niche);
  const proofNicheKey = resolveProofGalleryNiche(
    niche ||
      (barberPreview
        ? "barber"
        : tattooPreview
          ? "tattoo"
          : beautySalonPreview
            ? "beauty_salon"
            : hvacPreview
              ? "hvac"
              : autoRepairPreview
                ? "auto_repair"
                : fishingGuidePreview
                  ? "fishing_guide"
                  : huntingGuidePreview
                    ? "hunting_guide"
                    : electricalPreview
                      ? "electrical"
                      : niche === "plumbing" || isPlumbingCampaign(slug)
                        ? "plumbing"
                        : slug),
  );
  const desk = await readStorefrontDesk(slug);
  const proofSlots = await loadShopProofSlots(slug).catch(() => null);
  const loaded = await loadTenantStorefrontConfig(slug);
  const stored = desk?.config ? TenantStorefrontSchema.safeParse(desk.config) : null;
  const fileConfig = loaded.status === "ok" ? TenantStorefrontSchema.safeParse(loaded.config) : null;
  const parsed = stored?.success ? stored : fileConfig?.success ? fileConfig : null;
  if (barberPreview && !parsed?.success) {
    const tenant = {
      ...emptyOutreachTenant(slug),
      business: first(query.biz) || first(query.business) || "",
      city: first(query.city),
      county: first(query.county),
      phone: first(query.phone),
    };
    return <BarberOutreachLive tenant={tenant} slug={slug} studio={flag(query.studio)} />;
  }
  if (tattooPreview && !parsed?.success) {
    const tenant = {
      ...emptyOutreachTenant(slug),
      business: first(query.biz) || first(query.business) || "",
      city: first(query.city),
      county: first(query.county),
      phone: first(query.phone),
    };
    return <TattooOutreachLive tenant={tenant} slug={slug} studio={flag(query.studio)} />;
  }
  if (beautySalonPreview && !parsed?.success) {
    const tenant = {
      ...emptyOutreachTenant(slug),
      business: first(query.biz) || first(query.business) || "",
      city: first(query.city),
      county: first(query.county),
      phone: first(query.phone),
    };
    return <BeautySalonOutreachLive tenant={tenant} slug={slug} />;
  }
  if (hvacPreview && !parsed?.success) {
    const tenant = {
      ...emptyOutreachTenant(slug),
      business: first(query.biz) || first(query.business) || "",
      city: first(query.city),
      county: first(query.county),
      phone: first(query.phone),
    };
    return <HvacOutreachLive tenant={tenant} slug={slug} studio={flag(query.studio)} />;
  }
  if (autoRepairPreview && !parsed?.success) {
    const tenant = {
      ...emptyOutreachTenant(slug),
      business: first(query.biz) || first(query.business) || "",
      city: first(query.city),
      county: first(query.county),
      phone: first(query.phone),
    };
    return <AutoRepairOutreachLive tenant={tenant} slug={slug} studio={flag(query.studio)} />;
  }
  if (fishingGuidePreview && !parsed?.success) {
    const tenant = {
      ...emptyOutreachTenant(slug),
      business: first(query.biz) || first(query.business) || "",
      city: first(query.city),
      county: first(query.county),
      phone: first(query.phone),
    };
    return <FishingGuideOutreachLive tenant={tenant} slug={slug} studio={flag(query.studio)} />;
  }
  if (huntingGuidePreview && !parsed?.success) {
    const tenant = {
      ...emptyOutreachTenant(slug),
      business: first(query.biz) || first(query.business) || "",
      city: first(query.city),
      county: first(query.county),
      phone: first(query.phone),
    };
    return <HuntingGuideOutreachLive tenant={tenant} slug={slug} studio={flag(query.studio)} />;
  }
  if (electricalPreview && !parsed?.success) {
    const tenant = {
      ...emptyOutreachTenant(slug),
      business: first(query.biz) || first(query.business) || "",
      city: first(query.city),
      county: first(query.county),
      phone: first(query.phone),
    };
    return (
      <ElectricianOutreachLive
        tenant={tenant}
        config={DEFAULT_ELECTRICIAN_OUTREACH}
        studio={flag(query.studio)}
        tracking={{ utmSource: first(query.utm_source), county: tenant.county, stopToken: first(query.t) }}
      />
    );
  }
  if (!parsed?.success) {
    const target = await leadPreviewTarget(slug, query);
    if (target) redirect(target);
  }
  if (loaded.status === "invalid" && !parsed) notFound();

  if (parsed?.success) {
    const phase: UnlockPhase = desk?.phase ?? "locked";
    const themeKey = themeKeyFromSearch(query);
    const config = parsed.data;
    if (themeKey) {
      const skin = showcaseTheme(themeKey);
      config.theme = {
        ...config.theme,
        showcaseThemeId: themeKey,
        ringColor: skin.ring,
        ringHot: skin.ringHot,
        callCta: skin.call,
        bookCta: skin.book,
        primaryAccent: skin.book,
        secondaryAccent: skin.call,
      };
    }
    const renderConfig =
      proofSlots?.heroUrl
        ? {
            ...config,
            hero: {
              ...config.hero,
              media: { ...config.hero.media, kind: "image" as const, posterUrl: proofSlots.heroUrl, videoUrl: "" },
            },
          }
        : config;
    const team = await loadShopEmployeesForPublic(slug);
    const funnelAttribution = parseStorefrontAttribution(query, slug);
    let situationCreative: import("@/lib/axiom/situation-creative-router").SituationCreativePack | null = null;
    try {
      const { getSql } = await import("@/lib/db");
      const sql = await getSql();
      const { loadStorefrontSituationBundle } = await import("@/lib/axiom/situation-creative-router.server");
      const qFlat = Object.fromEntries(
        Object.entries(query).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]),
      ) as Record<string, string | undefined>;
      const bundle = await loadStorefrontSituationBundle({
        sql,
        shopId: config.tenantId,
        slug,
        tradeNiche: proofNicheKey || niche || config.slug,
        zipCode: config.conversion?.serviceCities?.[0] ?? "",
        query: qFlat,
      });
      situationCreative = bundle.creative;
      if (!funnelAttribution.situationTag) funnelAttribution.situationTag = bundle.creative.situationTag;
      if (!funnelAttribution.tenantSlug) funnelAttribution.tenantSlug = slug;
      if (!funnelAttribution.campaignId) {
        funnelAttribution.campaignId = `situation_${bundle.creative.situationTag}`;
      }
    } catch {
      situationCreative = null;
    }
    return (
      <>
        <StorefrontCriticalHero config={renderConfig} proofHeroUrl={proofSlots?.heroUrl} />
        <StorefrontRenderer
          config={renderConfig}
          initialUrgency={flag(query.urgent) || flag(query.emergency)}
          funnelContext={first(query.ctx) || null}
          intentDebug={flag(query.intent_debug)}
          phase={phase}
          proofSlots={proofSlots}
          nicheKey={proofNicheKey}
          teamEmployees={team.employees}
          teamPortfolio={team.portfolio}
          funnelAttribution={funnelAttribution}
          situationCreative={situationCreative}
        />
      </>
    );
  }

  const preloaded = await loadPreloadedLeadStorefront(slug);
  if (preloaded) {
    const funnelAttribution = parseStorefrontAttribution(query, slug);
    return (
      <>
        <StorefrontCriticalHero config={preloaded} />
        <StorefrontRenderer
          config={preloaded}
          initialUrgency={flag(query.urgent) || flag(query.emergency)}
          funnelContext={first(query.ctx) || null}
          intentDebug={flag(query.intent_debug)}
          phase="locked"
          proofSlots={null}
          funnelAttribution={funnelAttribution}
          nicheKey={proofNicheKey}
        />
      </>
    );
  }

  const demo = featuredDemo(slug);
  if (!demo) notFound();
  if (demo.href) redirect(`${demo.href}?showcase=1&template=${demo.slug}`);

  const build = featuredShowcase(demo);
  if (!build) notFound();

  return (
    <iframe
      title={demo.name}
      src={showcaseSrc(build, build.entry)}
      className="block h-dvh w-full border-0 bg-black"
    />
  );
}
