import type { Employee } from "@/lib/axiom/types";
import { DEFAULT_DASHBOARD } from "@/lib/axiom/dashboard.ts";

const WEEK: Employee["availability"] = {
  mon: true,
  tue: true,
  wed: true,
  thu: true,
  fri: true,
  sat: true,
  sun: false,
};

/** Shown on the public storefront when the shop has no employee rows yet. */
export function sampleEmployeesForShop(shopId: string, shopName: string, niche: string): Employee[] {
  const lead: Employee = {
    id: `${shopId}-sample-lead`,
    shopId,
    displayName: shopName.split(" ")[0] || "Lead pro",
    title: niche.replace(/-/g, " "),
    bio: "Profile goes live when your crew is added in admin — book here to try the flow.",
    phone: "",
    avatarUrl: "",
    inviteStatus: "claimed",
    serviceIds: [],
    dashboardConfig: DEFAULT_DASHBOARD,
    availability: WEEK,
  };
  const apprentice: Employee = {
    id: `${shopId}-sample-apprentice`,
    shopId,
    displayName: "Second chair",
    title: "Specialist",
    bio: "Invite your team from owner admin to replace this sample card.",
    phone: "",
    avatarUrl: "",
    inviteStatus: "pending",
    serviceIds: [],
    dashboardConfig: DEFAULT_DASHBOARD,
    availability: { ...WEEK, sun: false },
  };
  return [lead, apprentice];
}