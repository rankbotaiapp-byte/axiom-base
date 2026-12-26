import assert from "node:assert/strict";
import test from "node:test";
import { collageServiceHintFromTile } from "./collage-studio.ts";
import {
  STOREFRONT_ATTRIBUTION_KEYS,
  appendPublishAttributionToUrl,
  buildMicroCommitAttributionAnswers,
  parseStorefrontAttribution,
  resolveServiceIdFromAttribution,
  storefrontAttributionToIntakeAnswers,
} from "./storefront-attribution.ts";
import { mergeJobLeadAnswers } from "./storefront-job-lead.ts";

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

test("STOREFRONT_ATTRIBUTION_KEYS includes service and post_id smart tags", () => {
  assert.ok(STOREFRONT_ATTRIBUTION_KEYS.includes("service"));
  assert.ok(STOREFRONT_ATTRIBUTION_KEYS.includes("post_id"));
  assert.ok(STOREFRONT_ATTRIBUTION_KEYS.includes("collage_hash"));
});

test("parseStorefrontAttribution maps query keys", () => {
  const attr = parseStorefrontAttribution(
    {
      utm_source: "collage_autopilot",
      utm_medium: "social",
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
  assert.equal(answers.utm_medium, "social");
  assert.equal(answers.utm_campaign, "plumbing2");
  assert.equal(answers.tile_id, "plumbing2_r0_c2");
  assert.equal(answers.collage_hash, "hash_1");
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
  assert.equal(
    resolveServiceIdFromAttribution(SERVICES, { service: "drain cleaning", tileId: "", utmCampaign: "" }),
    "drain",
  );
});

test("resolveServiceIdFromAttribution maps tile_id via collageServiceHintFromTile", () => {
  const tileId = "plumbing2_r0_c2";
  const hint = collageServiceHintFromTile("plumbing2", tileId);
  assert.ok(hint.length >= 3);
  const services = [
    ...SERVICES,
    {
      id: "hint-match",
      title: hint.split(" ").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" "),
      summary: "",
      startingPriceLabel: "$0",
      estimatedDuration: "1h",
      isEmergencyEligible: false,
    },
  ];
  const id = resolveServiceIdFromAttribution(services, {
    service: "",
    tileId,
    utmCampaign: "plumbing2",
  });
  assert.equal(id, "hint-match");
});

test("appendPublishAttributionToUrl keeps service and post_id on storefront paths", () => {
  const path = appendPublishAttributionToUrl("/t/miller-plumbing", {
    utmSource: "autopilot",
    utmMedium: "social",
    utmCampaign: "plumbing2",
    tileId: "plumbing2_r0_c2",
    collageHash: "hash_x",
    postId: "soc_post_42",
    service: "drain-cleaning",
  });
  assert.match(path, /^\/t\/miller-plumbing\?/);
  assert.match(path, /utm_source=autopilot/);
  assert.match(path, /collage_hash=hash_x/);
  assert.match(path, /post_id=soc_post_42/);
  assert.match(path, /service=drain-cleaning/);
});

test("buildMicroCommitAttributionAnswers merges body, nested attribution, and serviceId", () => {
  const answers = buildMicroCommitAttributionAnswers({
    attribution: {
      utm_source: "collage_autopilot",
      tile_id: "plumbing2_r0_c2",
      collage_hash: "hash_abc",
      post_id: "post_99",
      service: "emergency",
    },
    serviceId: "emergency",
  });
  assert.equal(answers.utm_source, "collage_autopilot");
  assert.equal(answers.post_id, "post_99");
  assert.equal(answers.service, "emergency");
  assert.equal(answers.service_id, "emergency");
  assert.equal(answers.collage_hash, "hash_abc");
});

test("buildMicroCommitAttributionAnswers allows top-level utm fields to override nested map", () => {
  const answers = buildMicroCommitAttributionAnswers({
    attribution: { utm_source: "old" },
    utm_source: "collage_autopilot",
    post_id: "p1",
  });
  assert.equal(answers.utm_source, "collage_autopilot");
  assert.equal(answers.post_id, "p1");
});

test("micro-commit attribution persists on job lead answers via mergeJobLeadAnswers", () => {
  const attribution = buildMicroCommitAttributionAnswers({
    attribution: {
      utm_source: "collage_autopilot",
      tile_id: "plumbing2_r0_c1",
      collage_hash: "hash_1",
      post_id: "soc_9",
      service: "drain",
    },
    serviceId: "drain",
  });
  const persisted = mergeJobLeadAnswers(attribution, {
    job_lead_status: "pending_slot",
    issue_summary: "Slow drain",
    zip_or_city: "97501",
    claim_token: "job_x",
    claim_deadline_iso: "2026-12-04T12:00:00.000Z",
  });
  assert.equal(persisted.job_lead_status, "pending_slot");
  assert.equal(persisted.utm_source, "collage_autopilot");
  assert.equal(persisted.tile_id, "plumbing2_r0_c1");
  assert.equal(persisted.post_id, "soc_9");
  assert.equal(persisted.service_id, "drain");
});