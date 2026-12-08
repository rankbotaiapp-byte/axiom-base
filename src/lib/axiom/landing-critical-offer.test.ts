import assert from "node:assert/strict";
import test from "node:test";
import {
  LANDING_CRITICAL_ANONYMOUS_HEADLINE,
  LANDING_CRITICAL_TRADES,
  normalizeLandingCriticalTrade,
  resolveLandingCriticalCtaLabel,
  resolveLandingCriticalHeadline,
} from "./landing-critical-offer.ts";

test("normalizeLandingCriticalTrade maps aliases and defaults to plumbing", () => {
  assert.equal(normalizeLandingCriticalTrade("electrician"), "electrical");
  assert.equal(normalizeLandingCriticalTrade("auto-repair"), "auto_repair");
  assert.equal(normalizeLandingCriticalTrade("fishing-guide"), "fishing_guide");
  assert.equal(normalizeLandingCriticalTrade("hunting"), "hunting_guide");
  assert.equal(normalizeLandingCriticalTrade(""), "plumbing");
  assert.equal(normalizeLandingCriticalTrade("landscaping"), "plumbing");
});

test("anonymous headlines match all eight canonical trades", () => {
  for (const trade of LANDING_CRITICAL_TRADES) {
    const headline = resolveLandingCriticalHeadline({ trade });
    assert.equal(headline, LANDING_CRITICAL_ANONYMOUS_HEADLINE[trade]);
    assert.ok(headline.includes("Axiom books"), trade);
    assert.ok(!headline.includes("bookings while you are on the truck"), trade);
  }
});

test("personalized headlines include business, city, and trade-specific suffix", () => {
  assert.equal(
    resolveLandingCriticalHeadline({
      trade: "hvac",
      businessName: "Audit HVAC Co",
      city: "Medford",
    }),
    "Audit HVAC Co · Medford — Never miss another urgent dispatch — Axiom books while you're on the truck",
  );
  assert.equal(
    resolveLandingCriticalHeadline({
      trade: "barber",
      businessName: "Main St Barber",
    }),
    "Main St Barber — Fill open chairs automatically — Axiom books while you're cutting",
  );
});

test("missing trade on personalized links falls back to plumbing copy", () => {
  assert.equal(
    resolveLandingCriticalHeadline({
      businessName: "Miller Plumbing",
      city: "Medford",
    }),
    "Miller Plumbing · Medford — Never miss another emergency call — Axiom books while you're on the truck",
  );
});

test("CTA label unchanged for audit thumb zone", () => {
  assert.equal(resolveLandingCriticalCtaLabel("Miller Plumbing"), "Claim Miller Plumbing for $1");
  assert.equal(resolveLandingCriticalCtaLabel(""), "Unlock for $1 — 14 days");
});