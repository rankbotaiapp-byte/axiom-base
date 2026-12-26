/** Owner desk pulse rollups and connection pills (pure). */

import { rollupAttributedAppointments } from "./booking-attribution-rollup.ts";
import { type AttributionBucket } from "./booking-attribution.ts";
import { metricsFromAppointments, type ChaChingMetrics } from "./cha-ching-metrics.ts";
import type { Appointment, Billing, Service } from "./types.ts";

export const OWNER_DESK_MODES = ["overview", "hero", "services", "accounts", "proof"] as const;
export type OwnerDeskMode = (typeof OWNER_DESK_MODES)[number];

export const PULSE_KINDS = ["view", "tap_call", "service_select"] as const;
export type PulseKind = (typeof PULSE_KINDS)[number];

export type ConnectionPillState = "connected" | "reconnect" | "paused";

export type ConnectionPill = {
  platform: "facebook" | "instagram" | "gbp";
  label: string;
  state: ConnectionPillState;
};

export type PulseEventRow = {
  kind: string;
  tileId?: string;
  utmCampaign?: string;
  postId?: string;
  service?: string;
  isSimulated?: boolean;
  createdAt?: string;
};

export type LeadPulseRow = {
  answers?: Record<string, unknown> | null;
  isSimulated?: boolean;
  createdAt?: string;
  jobLeadStatus?: string;
};

export type { AttributionBucket };

export type OwnerDeskPulse = {
  views: number;
  tapToCall: number;
  serviceSelections: number;
  microCommits: number;
  bookingCompletions: number;
  viewsToday: number;
  tapToCallToday: number;
  serviceSelectionsToday: number;
  microCommitsToday: number;
  bookingCompletionsToday: number;
  byTile: AttributionBucket[];
  byCampaign: AttributionBucket[];
  byPost: AttributionBucket[];
  byService: AttributionBucket[];
  feed: Array<{ at: string; source: string; service: string }>;
  roi: ChaChingMetrics;
  connections: ConnectionPill[];
};

export function parseOwnerDeskMode(raw: string | null | undefined): OwnerDeskMode {
  const value = String(raw ?? "")
    .trim()
    .toLowerCase();
  return (OWNER_DESK_MODES as readonly string[]).includes(value) ? (value as OwnerDeskMode) : "overview";
}

export function parsePulseKind(raw: unknown): PulseKind | null {
  const value = String(raw ?? "")
    .trim()
    .toLowerCase();
  return (PULSE_KINDS as readonly string[]).includes(value) ? (value as PulseKind) : null;
}

export function connectionPillForAccount(input: {
  platform: ConnectionPill["platform"];
  status?: string | null;
  socialPaused?: boolean;
}): ConnectionPill {
  const labels = { facebook: "Facebook", instagram: "Instagram", gbp: "Google" } as const;
  if (input.socialPaused) {
    return { platform: input.platform, label: labels[input.platform], state: "paused" };
  }
  const status = String(input.status ?? "")
    .trim()
    .toLowerCase();
  if (status === "needs_reauth" || status === "revoked") {
    return { platform: input.platform, label: labels[input.platform], state: "reconnect" };
  }
  if (status === "active") {
    return { platform: input.platform, label: labels[input.platform], state: "connected" };
  }
  return { platform: input.platform, label: labels[input.platform], state: "paused" };
}

export function buildConnectionPills(input: {
  accounts: Array<{ platform: string; status: string }>;
  socialPaused: boolean;
}): ConnectionPill[] {
  const byPlatform = new Map(input.accounts.map((row) => [row.platform.toLowerCase(), row.status]));
  return (["facebook", "instagram", "gbp"] as const).map((platform) =>
    connectionPillForAccount({
      platform,
      status: byPlatform.get(platform) ?? "",
      socialPaused: input.socialPaused,
    }),
  );
}

function bump(map: Map<string, AttributionBucket>, key: string, field: "clicks" | "bookings") {
  const clean = key.trim();
  if (!clean) return;
  const row = map.get(clean) ?? { key: clean, clicks: 0, bookings: 0, revenueCents: 0 };
  row[field] += 1;
  map.set(clean, row);
}

function mergeAttributionBuckets(base: AttributionBucket[], extra: AttributionBucket[]): AttributionBucket[] {
  const map = new Map<string, AttributionBucket>();
  for (const row of [...base, ...extra]) {
    const clean = row.key.trim();
    if (!clean) continue;
    const prev = map.get(clean) ?? { key: clean, clicks: 0, bookings: 0, revenueCents: 0 };
    prev.clicks += row.clicks;
    prev.bookings += row.bookings;
    prev.revenueCents += row.revenueCents;
    map.set(clean, prev);
  }
  return sortedBuckets(map);
}

function sortedBuckets(map: Map<string, AttributionBucket>): AttributionBucket[] {
  return [...map.values()].sort((a, b) => b.bookings - a.bookings || b.clicks - a.clicks || a.key.localeCompare(b.key));
}

function answerString(answers: Record<string, unknown> | null | undefined, key: string): string {
  return String(answers?.[key] ?? "").trim();
}

function pacificYmd(iso: string | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(d);
}

function todayPacific(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(now);
}

function countLeadFunnel(leads: LeadPulseRow[]): { microCommits: number; bookingCompletions: number } {
  let microCommits = 0;
  let bookingCompletions = 0;
  for (const lead of leads) {
    const status = String(lead.jobLeadStatus || answerString(lead.answers ?? {}, "job_lead_status"));
    const tile = answerString(lead.answers ?? {}, "tile_id");
    const campaign = answerString(lead.answers ?? {}, "utm_campaign");
    const post = answerString(lead.answers ?? {}, "post_id");
    if (status === "pending_slot" || status === "slot_locked" || status === "ACCEPTED" || tile || campaign || post) {
      microCommits += 1;
    }
    if (status === "slot_locked" || status === "ACCEPTED") bookingCompletions += 1;
  }
  return { microCommits, bookingCompletions };
}

export function rollupOwnerDeskPulse(input: {
  events: PulseEventRow[];
  leads: LeadPulseRow[];
  appointments: Appointment[];
  services: Service[];
  billing?: Billing | null;
  accounts: Array<{ platform: string; status: string }>;
  socialPaused: boolean;
}): OwnerDeskPulse {
  const liveEvents = input.events.filter((row) => !row.isSimulated);
  const liveLeads = input.leads.filter((row) => !row.isSimulated);
  const today = todayPacific();
  const todayEvents = liveEvents.filter((row) => pacificYmd(row.createdAt) === today);
  const todayLeads = liveLeads.filter((row) => pacificYmd(row.createdAt) === today);
  const byTile = new Map<string, AttributionBucket>();
  const byCampaign = new Map<string, AttributionBucket>();
  const byPost = new Map<string, AttributionBucket>();
  const byService = new Map<string, AttributionBucket>();
  for (const event of liveEvents) {
    if (event.kind === "view" || event.kind === "service_select") {
      bump(byTile, event.tileId ?? "", "clicks");
      bump(byCampaign, event.utmCampaign ?? "", "clicks");
      bump(byPost, event.postId ?? "", "clicks");
      bump(byService, event.service ?? "", "clicks");
    }
  }
  let microCommits = 0;
  let bookingCompletions = 0;
  const feed: Array<{ at: string; source: string; service: string }> = [];
  for (const lead of liveLeads) {
    const status = String(lead.jobLeadStatus || answerString(lead.answers ?? {}, "job_lead_status"));
    const tile = answerString(lead.answers ?? {}, "tile_id");
    const campaign = answerString(lead.answers ?? {}, "utm_campaign");
    const post = answerString(lead.answers ?? {}, "post_id");
    const service = answerString(lead.answers ?? {}, "service") || answerString(lead.answers ?? {}, "service_id");
    if (status === "pending_slot" || status === "slot_locked" || status === "ACCEPTED" || tile || campaign || post) {
      microCommits += 1;
    }
    if (status === "slot_locked" || status === "ACCEPTED") {
      bookingCompletions += 1;
      bump(byTile, tile, "bookings");
      bump(byCampaign, campaign, "bookings");
      bump(byPost, post, "bookings");
      feed.push({
        at: lead.createdAt ?? "",
        source: post || campaign || tile || answerString(lead.answers ?? {}, "utm_source") || "storefront",
        service: service || "booking",
      });
    }
  }
  feed.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const aptRows = input.appointments
    .filter((row) => {
      const simulated = (row as Appointment & { isSimulated?: boolean }).isSimulated;
      return !simulated && row.status !== "cancelled";
    })
    .map((row) => ({
      ...row,
      isSimulated: false,
    }));
  const attributed = rollupAttributedAppointments(aptRows, input.services);
  const todayRollup = countLeadFunnel(todayLeads);
  return {
    views: liveEvents.filter((row) => row.kind === "view").length,
    tapToCall: liveEvents.filter((row) => row.kind === "tap_call").length,
    serviceSelections: liveEvents.filter((row) => row.kind === "service_select").length,
    microCommits,
    bookingCompletions,
    viewsToday: todayEvents.filter((row) => row.kind === "view").length,
    tapToCallToday: todayEvents.filter((row) => row.kind === "tap_call").length,
    serviceSelectionsToday: todayEvents.filter((row) => row.kind === "service_select").length,
    microCommitsToday: todayRollup.microCommits,
    bookingCompletionsToday: todayRollup.bookingCompletions,
    byTile: mergeAttributionBuckets(sortedBuckets(byTile), attributed.byTile).slice(0, 8),
    byCampaign: mergeAttributionBuckets(sortedBuckets(byCampaign), attributed.byCampaign).slice(0, 8),
    byPost: mergeAttributionBuckets(sortedBuckets(byPost), attributed.byPost).slice(0, 8),
    byService: mergeAttributionBuckets(sortedBuckets(byService), attributed.byService).slice(0, 8),
    feed: feed.slice(0, 12),
    roi: metricsFromAppointments(input.appointments, input.services, {
      plan: input.billing?.plan,
      status: input.billing?.status,
      priceCents: input.billing?.priceCents,
    }),
    connections: buildConnectionPills({ accounts: input.accounts, socialPaused: input.socialPaused }),
  };
}
