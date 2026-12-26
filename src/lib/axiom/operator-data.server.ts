import "server-only";

import { getSql } from "@/lib/db";
import { cleanShopSlug } from "./hydrate-storefront";
import { normalizeShopNiche, type AccessMode, type ShopNotice } from "./types";
import type { OperatorDeskPayload } from "./operator-desk-types";
import { cleanTenantRouteSlug } from "./tenant-route-slug";
import { tradeLoopUrl } from "../../config/catalog";
import { DEFAULT_DASHBOARD } from "./dashboard";
import { parseLayout, parseThemeProfile } from "./storefront";
import { defaultTradeProfile } from "./trade-layout";

export async function loadShopNotices(shopId: string, limit = 24): Promise<ShopNotice[]> {
  const sql = await getSql();
  const rows = await sql<{
    id: string;
    channel: ShopNotice["channel"];
    kind: ShopNotice["kind"];
    employee_id: string | null;
    destination: string;
    subject: string;
    body: string;
    status: ShopNotice["status"];
    detail: string;
    created_at: string;
  }>`
    select id, channel, kind, employee_id, destination, subject, body, status, detail, created_at::text
    from shop_notifications
    where shop_id = ${shopId}
    order by created_at desc
    limit ${limit}
  `.catch(() => []);
  return rows.map((row) => ({
    id: row.id,
    channel: row.channel,
    kind: row.kind,
    employeeId: row.employee_id,
    destination: row.destination,
    subject: row.subject,
    body: row.body,
    status: row.status,
    detail: row.detail,
    createdAt: row.created_at,
  }));
}

export async function loadOperatorDeskSnapshot(slug: string) {
  const key = cleanShopSlug(slug);
  const sql = await getSql();
  const shops = await sql<{
    id: string;
    slug: string;
    name: string | null;
    niche: string | null;
    owner_user_id: string | null;
    admin_password_hash: string | null;
  }>`
    select id, slug, name, niche, owner_user_id, admin_password_hash
    from shops where slug = ${key} limit 1
  `.catch(() => []);
  const shop = shops[0];
  if (!shop) return null;
  const notices = await loadShopNotices(shop.id);
  return {
    shop: {
      id: shop.id,
      slug: shop.slug,
      name: shop.name || shop.slug,
      niche: shop.niche || "contractor",
      ownerUserId: shop.owner_user_id,
      needsAdminPassword: !shop.admin_password_hash,
    },
    notices,
  };
}

export async function buildOperatorDeskPayload(rawSlug: string): Promise<OperatorDeskPayload | null> {
  const slug = cleanTenantRouteSlug(rawSlug) ?? cleanShopSlug(rawSlug);
  if (!slug) return null;
  const snap = await loadOperatorDeskSnapshot(slug);
  if (!snap) return null;
  const mode: AccessMode = "owner";
  const niche = normalizeShopNiche(snap.shop.niche);
  return {
    mode,
    shop: {
      id: snap.shop.id,
      slug: snap.shop.slug,
      name: snap.shop.name,
      niche,
      customNiche: "",
      tagline: "",
      description: "",
      ringColor: "#00f2fe",
      heroImageUrl: "",
      heroVideoUrl: tradeLoopUrl(niche),
      heroBlendPercent: 60,
      heroEffectType: "smoke",
      heroBrandingTagline: "",
      heroPrompt: "",
      morphDurationSec: 4.5,
      introPreset: "kenburns",
      introSpeed: 40,
      introIntensity: 45,
      primaryServiceId: null,
      isShowcase: false,
      ownerUserId: snap.shop.ownerUserId,
      onboardingStep: "complete",
      onboarding: { hero: true, service: true, employee: true, testBooked: true },
      hours: {},
      address: "",
      acceptsCard: false,
      worksAlone: false,
      dashboardOverride: false,
      dashboardConfig: DEFAULT_DASHBOARD,
      themeProfile: parseThemeProfile(undefined, niche),
      neonAccent: "#00f2fe",
      glowEnabled: true,
      layout: parseLayout(undefined),
      tradeProfile: defaultTradeProfile(niche),
      createdAt: new Date().toISOString(),
    },
    appointments: [],
    billing: null,
    services: [],
    employees: [],
    notices: snap.notices,
    notifyEmail: "",
    notifyPhone: "",
    notifySmsEnabled: false,
    notifyEmailEnabled: false,
    notificationPhone: "",
    notificationEmail: "",
    payments: {
      processorReady: false,
      connected: false,
      chargesEnabled: false,
      connectStatus: "none",
    },
  };
}