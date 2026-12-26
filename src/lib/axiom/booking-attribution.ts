/**
 * Booking-time attribution snapshot (pure). Stored on appointments / appointment_requests.
 */

export type AttributionBucket = {
  key: string;
  clicks: number;
  bookings: number;
  revenueCents: number;
};

export type BookingAttributionJson = {
  post_id: string;
  tile_id: string;
  utm_campaign: string;
  service_id: string;
};

const CLIP = (value: unknown, max: number): string =>
  String(value ?? "")
    .trim()
    .slice(0, max);

export function emptyBookingAttribution(): BookingAttributionJson {
  return { post_id: "", tile_id: "", utm_campaign: "", service_id: "" };
}

export function bookingAttributionFromAnswers(answers: Record<string, string> | undefined): BookingAttributionJson {
  const row = answers ?? {};
  return {
    post_id: CLIP(row.post_id, 80),
    tile_id: CLIP(row.tile_id, 80),
    utm_campaign: CLIP(row.utm_campaign, 80),
    service_id: CLIP(row.service_id, 80),
  };
}

export function bookingAttributionHasData(attr: BookingAttributionJson): boolean {
  return Boolean(attr.post_id || attr.tile_id || attr.utm_campaign || attr.service_id);
}

export function parseBookingAttributionJson(raw: unknown): BookingAttributionJson {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return emptyBookingAttribution();
  const row = raw as Record<string, unknown>;
  return {
    post_id: CLIP(row.post_id, 80),
    tile_id: CLIP(row.tile_id, 80),
    utm_campaign: CLIP(row.utm_campaign, 80),
    service_id: CLIP(row.service_id, 80),
  };
}

/** Merge lead answers with resolved desk service (desk wins when set). */
export function finalizeBookingAttribution(
  answers: Record<string, string> | undefined,
  resolvedServiceId: string | undefined,
): BookingAttributionJson {
  const base = bookingAttributionFromAnswers(answers);
  const service = CLIP(resolvedServiceId ?? base.service_id, 80);
  return { ...base, service_id: service || base.service_id };
}

export function bookingAttributionToSqlJson(attr: BookingAttributionJson): string {
  return JSON.stringify(attr);
}