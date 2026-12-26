import type { BookingAttributionJson } from "./booking-attribution";
import { parseBookingAttributionJson } from "./booking-attribution";
import type { AttributionBucket } from "./booking-attribution.ts";
import type { Appointment, Service } from "./types";
import { estimateAppointmentCents } from "./cha-ching-metrics.ts";

export type AttributedAppointmentRow = Appointment & {
  isSimulated?: boolean;
  attributionJson?: BookingAttributionJson;
};

function bump(
  map: Map<string, AttributionBucket>,
  key: string,
  field: "bookings" | "revenueCents",
  delta = 1,
) {
  const clean = key.trim();
  if (!clean) return;
  const row = map.get(clean) ?? { key: clean, clicks: 0, bookings: 0, revenueCents: 0 };
  row[field] += delta;
  map.set(clean, row);
}

export function rollupAttributedAppointments(
  appointments: AttributedAppointmentRow[],
  services: Service[],
): {
  byPost: AttributionBucket[];
  byTile: AttributionBucket[];
  byCampaign: AttributionBucket[];
  byService: AttributionBucket[];
} {
  const byPost = new Map<string, AttributionBucket>();
  const byTile = new Map<string, AttributionBucket>();
  const byCampaign = new Map<string, AttributionBucket>();
  const byService = new Map<string, AttributionBucket>();

  for (const row of appointments) {
    if (row.status === "cancelled") continue;
    if (row.isSimulated) continue;
    const attr =
      row.attributionJson ??
      parseBookingAttributionJson((row as AttributedAppointmentRow & { attribution_json?: unknown }).attribution_json);
    if (!attr.post_id && !attr.tile_id && !attr.utm_campaign && !attr.service_id) continue;
    const revenue = estimateAppointmentCents(row, services);
    bump(byPost, attr.post_id, "bookings");
    bump(byTile, attr.tile_id, "bookings");
    bump(byCampaign, attr.utm_campaign, "bookings");
    const serviceKey = attr.service_id || row.serviceId;
    bump(byService, serviceKey, "bookings");
    if (revenue > 0) {
      bump(byPost, attr.post_id, "revenueCents", revenue);
      bump(byTile, attr.tile_id, "revenueCents", revenue);
      bump(byCampaign, attr.utm_campaign, "revenueCents", revenue);
      bump(byService, serviceKey, "revenueCents", revenue);
    }
  }

  const sort = (map: Map<string, AttributionBucket>) =>
    [...map.values()].sort(
      (a, b) => b.revenueCents - a.revenueCents || b.bookings - a.bookings || a.key.localeCompare(b.key),
    );

  return {
    byPost: sort(byPost).slice(0, 12),
    byTile: sort(byTile).slice(0, 12),
    byCampaign: sort(byCampaign).slice(0, 12),
    byService: sort(byService).slice(0, 12),
  };
}