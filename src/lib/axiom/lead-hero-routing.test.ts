import assert from "node:assert/strict";
import test from "node:test";
import {
  classifyLeadHeroRoute,
  leadHasStorefront,
  leadHasWebImages,
  heroQueueTrack,
  heroQueueTrackLabel,
  parseHeroStatus,
} from "./lead-hero-routing.ts";

test("Path A when no images and no storefront", () => {
  const route = classifyLeadHeroRoute({
    tradeType: "plumbing",
    tradeLabel: "Plumber",
    datasetImages: [],
    heroImageUrl: "",
    website: "",
    shopId: "",
    claimed: false,
  });
  assert.equal(route.path, "A");
  assert.equal(route.heroStatus, "auto_default_ready");
  assert.equal(route.outreachStatus, "ready_to_fire");
  assert.match(route.defaultVideoUrl, /plumber|axio/i);
});

test("Path B when dataset images exist", () => {
  assert.equal(leadHasWebImages({ datasetImages: ["https://example.com/a.jpg"] }), true);
  const route = classifyLeadHeroRoute({
    tradeType: "electrical",
    datasetImages: ["https://example.com/a.jpg"],
  });
  assert.equal(route.path, "B");
  assert.equal(route.heroStatus, "needs_axiom_recreation");
  assert.equal(route.outreachStatus, "held");
});

test("Path B when shop_id is set", () => {
  assert.equal(leadHasStorefront({ shopId: "abc" }), true);
  const route = classifyLeadHeroRoute({ tradeType: "hvac", shopId: "shop-1" });
  assert.equal(route.path, "B");
});

test("custom path when hero_status uploaded", () => {
  const route = classifyLeadHeroRoute({
    tradeType: "plumbing",
    heroStatus: "custom_axiom_uploaded",
    customHeroUrl: "/media/custom-heroes/x/hero.jpg",
  });
  assert.equal(route.path, "custom");
  assert.equal(parseHeroStatus("auto_default_ready"), "auto_default_ready");
});

test("hero queue track labels separate stock default from makeover and upgraded", () => {
  assert.equal(heroQueueTrack("auto_default_ready"), "standard_default");
  assert.equal(heroQueueTrackLabel(heroQueueTrack("auto_default_ready")), "Standard default hero");
  assert.equal(heroQueueTrack("needs_axiom_recreation"), "makeover");
  assert.equal(heroQueueTrack("custom_axiom_uploaded"), "custom_upgraded");
  assert.equal(heroQueueTrack(""), "unrouted");
});