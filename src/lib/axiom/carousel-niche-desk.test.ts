import assert from "node:assert/strict";
import { test } from "node:test";
import { leadMatchesCarouselDeskNiche } from "./carousel-niche-desk.ts";
import { classifyGuideServiceBucket, isGenericGuideLead } from "./guide-service-classify.ts";

test("generic guide does not match fishing or hunting carousel tabs", () => {
  const generic = {
    tradeType: "guide",
    tradeLabel: "Guide services",
    businessName: "Nina Brooks Guide TX 21",
  };
  assert.equal(classifyGuideServiceBucket(generic), "generic_guide");
  assert.equal(isGenericGuideLead(generic), true);
  assert.equal(leadMatchesCarouselDeskNiche(generic, "fishing_guide"), false);
  assert.equal(leadMatchesCarouselDeskNiche(generic, "hunting_guide"), false);
});

test("explicit fishing guide matches fishing tab only", () => {
  const fishing = {
    tradeType: "guide",
    tradeLabel: "Charter",
    businessName: "Rogue River Steelhead Guides",
  };
  assert.equal(classifyGuideServiceBucket(fishing), "fishing");
  assert.equal(leadMatchesCarouselDeskNiche(fishing, "fishing_guide"), true);
  assert.equal(leadMatchesCarouselDeskNiche(fishing, "hunting_guide"), false);
});

test("explicit hunting guide matches hunting tab", () => {
  const hunting = { tradeType: "hunting", tradeLabel: "Outfitter", businessName: "Elk Creek Hunts" };
  assert.equal(classifyGuideServiceBucket(hunting), "hunting");
  assert.equal(leadMatchesCarouselDeskNiche(hunting, "hunting_guide"), true);
  assert.equal(leadMatchesCarouselDeskNiche(hunting, "fishing_guide"), false);
});