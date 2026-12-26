import assert from "node:assert/strict";
import test from "node:test";
import {
  bookingAttributionFromAnswers,
  bookingAttributionHasData,
  finalizeBookingAttribution,
  parseBookingAttributionJson,
} from "./booking-attribution.ts";

test("bookingAttributionFromAnswers captures funnel keys", () => {
  const attr = bookingAttributionFromAnswers({
    post_id: "soc_1",
    tile_id: "plumbing2_r0_c2",
    utm_campaign: "plumbing2",
    service_id: "svc_drain",
  });
  assert.equal(attr.post_id, "soc_1");
  assert.equal(attr.service_id, "svc_drain");
  assert.equal(bookingAttributionHasData(attr), true);
});

test("bookingAttributionFromAnswers captures distribution funnel keys", () => {
  const attr = bookingAttributionFromAnswers({
    tenant_slug: "stedfast-plumbing-drain",
    situation_tag: "weather_freeze",
    channel: "organic_social",
    campaign_id: "freeze_jan",
  });
  assert.equal(attr.tenant_slug, "stedfast-plumbing-drain");
  assert.equal(attr.situation_tag, "weather_freeze");
  assert.equal(attr.campaign_id, "freeze_jan");
});

test("finalizeBookingAttribution prefers resolved desk service id", () => {
  const merged = finalizeBookingAttribution({ post_id: "soc_2", service_id: "svc_hint" }, "svc_booked");
  assert.equal(merged.service_id, "svc_booked");
  assert.equal(parseBookingAttributionJson(merged).post_id, "soc_2");
});