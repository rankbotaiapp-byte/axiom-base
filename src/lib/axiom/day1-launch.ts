/** Post-checkout Day-1 Launch Card — booking link + GBP paste targets. */

export const GBP_BOOKING_ORIGIN = "https://www.rankbotapp.com";

export function gbpStorefrontBookingUrl(slug: string): string {
  const clean = slug.trim();
  return `${GBP_BOOKING_ORIGIN}/t/${encodeURIComponent(clean)}?utm_source=gbp&utm_medium=booking`;
}