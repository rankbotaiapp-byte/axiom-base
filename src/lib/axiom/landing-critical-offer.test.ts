import assert from "node:assert/strict";
import test from "node:test";
import {
  LANDING_CRITICAL_ANONYMOUS_HEADLINE,
  LANDING_CRITICAL_TRADES,
  LANDING_PROOF_CTA,
  LANDING_PROOF_HEADLINE,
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

test("anonymous headlines match the proof-first offer for every trade", () => {
  for (const trade of LANDING_CRITICAL_TRADES) {
    const headline = resolveLandingCriticalHeadline({ trade });
    assert.equal(headline, LANDING_CRITICAL_ANONYMOUS_HEADLINE[trade]);
    assert.equal(headline, LANDING_PROOF_HEADLINE);
  }
});

test("personalized headlines keep the proof-first offer after business and city", () => {
  assert.equal(
    resolveLandingCriticalHeadline({
      trade: "hvac",
      businessName: "Audit HVAC Co",
      city: "Medford",
    }),
    `Audit HVAC Co · Medford — ${LANDING_PROOF_HEADLINE}`,
  );
  assert.equal(
    resolveLandingCriticalHeadline({
      trade: "barber",
      businessName: "Main St Barber",
    }),
    `Main St Barber — ${LANDING_PROOF_HEADLINE}`,
  );
});

test("missing trade on personalized links falls back to plumbing copy", () => {
  assert.equal(
    resolveLandingCriticalHeadline({
      businessName: "Miller Plumbing",
      city: "Medford",
    }),
    `Miller Plumbing · Medford — ${LANDING_PROOF_HEADLINE}`,
  );
});

test("CTA label is Try it for $1", () => {
  assert.equal(resolveLandingCriticalCtaLabel("Miller Plumbing"), LANDING_PROOF_CTA);
  assert.equal(resolveLandingCriticalCtaLabel(""), LANDING_PROOF_CTA);
});
