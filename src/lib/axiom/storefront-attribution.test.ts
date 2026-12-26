import assert from "node:assert/strict";
import test from "node:test";
import {
  appendPublishAttributionToUrl,
  parseStorefrontAttribution,
  resolveServiceIdFromAttribution,
  storefrontAttributionToIntakeAnswers,
} from "./storefront-attribution.ts";

const SERVICES = [
  {
    id: "drain",
    title: "Drain cleaning",
    summary: "",
    startingPriceLabel: "$99",
    estimatedDuration: "1h",
    isEmergencyEligible: false,
  },
  {
    id: "emergency",
    title: "Emergency dispatch",
    summary: "",
    startingPriceLabel: "$149",
    estimatedDuration: "ASAP",
    isEmergencyEligible: true,
  },
];

test("parseStorefrontAttribution maps query keys", () => {
  const attr = parseStorefrontAttribution(
    {
      utm_source: "collage_autopilot",
      utm_campaign: "plumbing2",
      tile_id: "plumbing2_r0_c2",
      collage_hash: "hash_1",
      service: "drain-cleaning",
      post_id: "soc_1",
    },
    "miller-plumbing",
  );
  const answers = storefrontAttributionToIntakeAnswers(attr);
  assert.equal(answers.utm_source, "collage_autopilot");
  assert.equal(answers.tile_id, "plumbing2_r0_c2");
  assert.equal(answers.service, "drain-cleaning");
  assert.equal(answers.post_id, "soc_1");
});

test("resolveServiceIdFromAttribution matches service slug and emergency tile", () => {
  assert.equal(
    resolveServiceIdFromAttribution(SERVICES, { service: "drain", tileId: "", utmCampaign: "" }),
    "drain",
  );
  assert.equal(
    resolveServiceIdFromAttribution(SERVICES, { service: "emergency", tileId: "", utmCampaign: "" }),
    "emergency",
  );
});

test("appendPublishAttributionToUrl keeps relative storefront paths", () => {
  const path = appendPublishAttributionToUrl("/t/miller-plumbing", {
    utmSource: "autopilot",
    utmMedium: "social",
    tileId: "tile_1",
    collageHash: "hash_x",
  });
  assert.match(path, /^\/t\/miller-plumbing\?/);
  assert.match(path, /utm_source=autopilot/);
  assert.match(path, /collage_hash=hash_x/);
});