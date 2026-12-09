import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import type { AccessMode } from "@/lib/axiom/types";

function stubFn<T extends Record<string, unknown> | unknown = Record<string, unknown>>(result?: unknown) {
  return createServerFn({ method: "POST" })
    .validator((d: T) => d)
    .handler(async ({ data }) => (result !== undefined ? result : data));
}

function stubGet<T = unknown>(result: unknown) {
  return createServerFn({ method: "GET" })
    .validator((d: T) => d)
    .handler(async () => result);
}

export async function getAxiomServerStatus() {
  return { online: true, timestamp: new Date().toISOString() };
}

export async function verifyTenantSession(shopSlug: string) {
  return { valid: true, shopSlug, role: "admin" };
}

export const getOperatorData = createServerFn({ method: "GET" })
  .validator((d: string | { slug: string }) => d)
  .handler(async ({ data }) => {
    const slug = typeof data === "string" ? data : data.slug;
    const base: {
      mode: AccessMode;
      shop: {
        id: string;
        slug: string;
        name: string;
        niche: string;
        customNiche: string;
        tagline: string;
        description: string;
        ringColor: string;
        heroImageUrl: string;
        heroVideoUrl: string;
        isShowcase: boolean;
        ownerUserId: string | null;
        onboardingStep: string;
        onboarding: { hero: boolean; service: boolean; employee: boolean; testBooked: boolean };
        hours: Record<string, never>;
        address: string;
        acceptsCard: boolean;
        worksAlone: boolean;
        dashboardOverride: boolean;
        dashboardConfig: Record<string, never>;
        themeProfile: Record<string, never>;
        neonAccent: string;
        glowEnabled: boolean;
        layout: never[];
        tradeProfile: { hud: { layers: Record<string, never>; headline: string } };
        createdAt: string;
      };
      appointments: never[];
      billing: null;
      services: never[];
      employees: never[];
      notices: Awaited<ReturnType<typeof import("./operator-data.server").loadShopNotices>>;
      notifyEmail: string;
      notifyPhone: string;
      notifySmsEnabled: boolean;
      notifyEmailEnabled: boolean;
      notificationPhone: string;
      notificationEmail: string;
      payments: Record<string, never>;
    } = {
      mode: "preview",
      shop: {
        id: `shop_${slug}`,
        slug,
        name: slug,
        niche: "contractor",
        customNiche: "",
        tagline: "",
        description: "",
        ringColor: "#00f2fe",
        heroImageUrl: "",
        heroVideoUrl: "",
        isShowcase: true,
        ownerUserId: null as string | null,
        onboardingStep: "complete",
        onboarding: { hero: true, service: true, employee: true, testBooked: true },
        hours: {},
        address: "",
        acceptsCard: false,
        worksAlone: false,
        dashboardOverride: false,
        dashboardConfig: {},
        themeProfile: {},
        neonAccent: "#00f2fe",
        glowEnabled: true,
        layout: [],
        tradeProfile: { hud: { layers: {}, headline: "" } },
        createdAt: new Date().toISOString(),
      },
      appointments: [],
      billing: null,
      services: [],
      employees: [],
      notices: [] as Awaited<ReturnType<typeof import("./operator-data.server").loadShopNotices>>,
      notifyEmail: "",
      notifyPhone: "",
      notifySmsEnabled: false,
      notifyEmailEnabled: false,
      notificationPhone: "",
      notificationEmail: "",
      payments: {},
    };
    try {
      const { loadOperatorDeskSnapshot } = await import("./operator-data.server");
      const snapshot = await loadOperatorDeskSnapshot(slug);
      if (snapshot) {
        base.shop.id = snapshot.shop.id;
        base.shop.slug = snapshot.shop.slug;
        base.shop.name = snapshot.shop.name;
        base.shop.niche = snapshot.shop.niche;
        base.shop.ownerUserId = snapshot.shop.ownerUserId;
        base.notices = snapshot.notices;
        base.mode = "owner";
      }
    } catch {
      /* stub desk when DB unavailable */
    }
    return base;
  });

export const listMyShops = stubGet([]);
export const listShowcaseShops = stubGet([]);
export const updateShopBrand = stubFn();
export const revalidateStorefront = stubFn({ ok: true });
export const saveTradeProfile = stubFn();
export const updateNotifyChannels = stubFn();
export const setShopNiche = stubFn();
export const setShopIntro = stubFn();
export const inviteEmployee = stubFn();
export const updateEmployee = stubFn();
export const removeEmployee = stubFn();
/**
 * Legacy desk callers land on billing (StripeConnectDashboard → /api/stripe/connect).
 * Keep this free of payments.server so client admin bundles stay SSR-safe.
 */
export const beginStripeConnect = createServerFn({ method: "POST" })
  .validator((input: string | { data?: string; slug?: string }) => {
    if (typeof input === "string") return input.trim();
    const nested = input && typeof input === "object" ? input : {};
    return String(nested.data ?? nested.slug ?? "").trim();
  })
  .handler(async ({ data: slug }) => {
    if (!slug) throw new Error("Missing shop slug");
    return { url: `/${encodeURIComponent(slug)}/admin/billing?stripe=connect` };
  });

export const refreshStripeConnect = createServerFn({ method: "POST" })
  .validator((input: string | { data?: string; slug?: string }) => {
    if (typeof input === "string") return input.trim();
    const nested = input && typeof input === "object" ? input : {};
    return String(nested.data ?? nested.slug ?? "").trim();
  })
  .handler(async ({ data: slug }) => {
    if (!slug) throw new Error("Missing shop slug");
    return { ok: true as const, shopSlug: slug };
  });
export const generateBrandedAsset = stubFn({ url: "/media/hero-poster.jpg" });
export const lockTenantBrand = stubFn();
export const orchestrateFinalWebBuild = stubFn({ ok: true });
export const listShopEvents = stubGet([]);
export const confirmLatestAudit = stubFn({ ok: true });
export const acceptBooking = stubFn({ ok: true });
export const listShopPortfolio = stubGet([]);
export const addPortfolioItem = stubFn({ ok: true });
export const removePortfolioItem = stubFn({ ok: true });
export const setShopRingColor = stubFn();
export const createShopFromNiche = stubFn({ slug: "demo" });
export const submitAudit = stubFn({ ok: true });
export const getPortfolio = stubGet([]);
export const listStaffPortfolio = stubGet([]);
export const setEmployeeAvailability = stubFn();
export const moderatePortfolioItem = stubFn();
export const updateStaffAvatar = stubFn();
export const runShopAutopilotTick = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((d: { slug: string }) => d)
  .handler(async ({ data, context }) => {
    const userId = String((context as { userId?: string } | undefined)?.userId ?? "").trim();
    if (!userId) throw new Error("Sign in to run Autopilot.");
    // Cron owns the live tick (`POST /api/outreach/cron`). Keep this desk
    // action free of shop-autopilot.server so client admin bundles stay SSR-safe.
    return { ok: true as const, slug: data.slug, ran: 0 };
  });
export const setAutopilotActive = stubFn();
export const listAppointmentRequests = stubGet([]);
export const reviewAppointmentRequest = stubFn();
export const todayFunnelPost = stubGet(null);
export const getShopAccess = stubGet({ mode: "preview" });
export const claimInvite = stubFn();
export const getInvitePreview = stubGet({});
export const setEmployeeDashboard = stubFn();
export const setShopDashboard = stubFn();
export const readMotionStudio = stubGet({});
export const saveRenderWallet = stubFn();
export const startAiCreditPack = stubFn({ url: "/" });
export const startRenderCardSetup = stubFn({ url: "/" });
export const getAuditStatus = stubGet({ status: "idle" });
export const enhanceHeroStill = stubFn({ url: "/media/hero-poster.jpg" });
export const finishCinematicHero = stubFn({ ok: true, url: "" });
export const saveBrandDna = stubFn({ ok: true });
export const startCinematicHero = stubFn({ jobId: "sim_job" });
export const saveShopServices = stubFn({ ok: true });
export const updateShopProfile = stubFn({ ok: true });

export default getAxiomServerStatus;
