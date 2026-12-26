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

/** Legacy TanStack RPC — browser desks should call `fetchOperatorDesk` → `/api/shop/operator-desk`. */
export const getOperatorData = createServerFn({ method: "GET" })
  .validator((d: string | { slug: string }) => d)
  .handler(async ({ data }) => {
    const slug = (typeof data === "string" ? data : data.slug).trim();
    void slug;
    throw new Error("Shop not found");
  });

export const listMyShops = stubGet([]);
export const listShowcaseShops = stubGet([]);
export const updateShopBrand = stubFn();
/** Cache invalidation runs on the matching App Router save handlers. */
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
/** Browser desks call `/api/admin/portfolio` so this module stays free of server-only imports. */
export const listShopPortfolio = stubGet([]);
export const addPortfolioItem = stubFn();
export const removePortfolioItem = stubFn();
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
