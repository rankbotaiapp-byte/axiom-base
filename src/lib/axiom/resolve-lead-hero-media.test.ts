import assert from "node:assert/strict";
import test from "node:test";
import { resolveLeadHeroMedia, leadHasCustomHeroUpgrade } from "./resolve-lead-hero-media.ts";

const HOSTED = "https://cdn.example/hero.jpg";
const LOOP = "https://cdn.example/hero.mp4";

test("custom image + mp4 uses upgraded tier and respects overlay toggle", () => {
  const on = resolveLeadHeroMedia({
    leadSlug: "stedfast-plumbing",
    tradeType: "plumbing",
    customHeroImageUrl: HOSTED,
    customHeroMp4Url: LOOP,
    heroOverlayEnabled: true,
  });
  assert.equal(on.tier, "custom_upgraded");
  assert.equal(on.stillUrl, HOSTED);
  assert.equal(on.videoUrl, LOOP);
  assert.equal(on.overlay, true);

  const off = resolveLeadHeroMedia({
    leadSlug: "stedfast-plumbing",
    customHeroImageUrl: HOSTED,
    heroOverlayEnabled: false,
  });
  assert.equal(off.overlay, false);
});

test("default tier always overlays niche default media", () => {
  const hero = resolveLeadHeroMedia({
    leadSlug: "lead-9",
    niche: "plumbing",
    heroStatus: "auto_default_ready",
  });
  assert.equal(hero.tier, "default");
  assert.equal(hero.source, "niche_default");
  assert.equal(hero.overlay, true);
  assert.ok(hero.videoUrl.includes("/media/"));
});

test("leadHasCustomHeroUpgrade detects split columns", () => {
  assert.equal(
    leadHasCustomHeroUpgrade({ leadSlug: "x", customHeroMp4Url: LOOP }),
    true,
  );
  assert.equal(
    leadHasCustomHeroUpgrade({ leadSlug: "x", heroStatus: "auto_default_ready" }),
    false,
  );
});

test("explicit fishing guide resolves fishing default loop, not generic fallback", () => {
  const hero = resolveLeadHeroMedia({
    leadSlug: "rogue-river",
    tradeType: "guide",
    tradeLabel: "Fly fishing charter",
    businessName: "Rogue Drift Co",
  });
  assert.equal(hero.tier, "default");
  assert.equal(hero.source, "niche_default");
  assert.ok(hero.videoUrl.includes("fishing"), hero.videoUrl);
  assert.notEqual(hero.videoUrl, "/media/guide-fallback-hero-animation.mp4");
  assert.equal(hero.overlay, true);
});

test("explicit hunting guide resolves hunting default loop", () => {
  const hero = resolveLeadHeroMedia({
    leadSlug: "elk-creek",
    tradeType: "hunting",
    businessName: "Elk Creek Outfitters",
  });
  assert.ok(hero.videoUrl.includes("hunting"), hero.videoUrl);
});

test("generic trade_type guide resolves generic outdoor fallback mp4 with overlay on", () => {
  const hero = resolveLeadHeroMedia({
    leadSlug: "nina-brooks-guide",
    tradeType: "guide",
    tradeLabel: "Guide services",
    businessName: "Nina Brooks Guide TX 21",
    phone: "5415550123",
    heroOverlayEnabled: true,
  });
  assert.equal(hero.videoUrl, "/media/guide-fallback-hero-animation.mp4");
  assert.equal(hero.overlay, true);
  assert.equal(hero.tier, "default");
});

test("generic guide with custom mp4 override wins over fallback loop", () => {
  const hero = resolveLeadHeroMedia({
    leadSlug: "nina-brooks-guide",
    tradeType: "guide",
    tradeLabel: "Guide services",
    customHeroMp4Url: LOOP,
  });
  assert.equal(hero.tier, "custom_upgraded");
  assert.equal(hero.videoUrl, LOOP);
});