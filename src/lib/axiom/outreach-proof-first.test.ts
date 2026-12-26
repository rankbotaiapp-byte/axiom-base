import assert from "node:assert/strict";
import test from "node:test";
import {
  buildOutreachEmailPersonalization,
  fillProofFirstTemplate,
  gapHookForLead,
  isOutreachDevTunnelOrigin,
  nicheWeatherExample,
  outreachEmailOrigin,
  personalizedPreviewUrl,
  renderPersonalizedOutreachEmail,
  plumbingTrickleTouch1Subject,
  trickleSubjectAbGroup,
  trickleSubjectVariantKey,
  OUTREACH_EMAIL_PUBLIC_ORIGIN,
  PROOF_FIRST_EMAIL_BODY,
  PROOF_FIRST_EMAIL_SUBJECT,
  PROOF_FIRST_EMAIL_SUBJECT_B,
} from "./outreach-proof-first.ts";

const winter = new Date("2026-12-25T12:00:00-08:00");

test("city falls back to your area and greeting falls back to business team", () => {
  const p = buildOutreachEmailPersonalization({
    businessName: "Rogue Rapid Plumbing",
    niche: "plumbing",
    now: winter,
  });
  assert.equal(p.city, "your area");
  assert.equal(p.first_name_or_team, "Rogue Rapid Plumbing team");
  assert.match(p.niche_weather_example, /frozen-pipe warnings/);
  const copiedName = buildOutreachEmailPersonalization({
    businessName: "Accurate Plumbing",
    firstName: "Accurate Plumbing",
    city: "Medford",
    niche: "plumbing",
    now: winter,
  });
  assert.equal(copiedName.first_name_or_team, "Accurate Plumbing team");
});

test("gap hook prefers rating, then missing website, then daily social updates", () => {
  assert.match(
    gapHookForLead({ rating: 4.9, reviewCount: 42, hasWebsite: true, website: "https://shop.example" }),
    /4\.9 from 42 reviews/,
  );
  assert.match(
    gapHookForLead({ businessName: "Acme Plumbing", hasWebsite: false, rating: 3.2, reviewCount: 2 }),
    /I didn't see a 24\/7 booking page live yet, so I mocked one up for you/,
  );
  assert.match(
    gapHookForLead({ hasWebsite: true, website: "https://shop.example", rating: 4.2, reviewCount: 20 }),
    /Facebook and Google/,
  );
});

test("electrical winter weather example matches the trades-floor hook", () => {
  assert.match(nicheWeatherExample("electrical", winter), /panel upgrades, generator hookups, and emergency breaker calls/);
});

test("preview URL prefers /t/{slug} and keeps an explicit https preview", () => {
  assert.equal(
    personalizedPreviewUrl({ origin: "https://axiom.example/", leadSlug: "stedfast-plumbing" }),
    "https://axiom.example/t/stedfast-plumbing",
  );
  assert.equal(
    personalizedPreviewUrl({ previewUrl: "https://rankbotapp.com/t/acme-plumbing?greet=1" }),
    "https://rankbotapp.com/t/acme-plumbing?greet=1",
  );
});

test("rendered email fills every personalization token", () => {
  const mail = renderPersonalizedOutreachEmail({
    businessName: "Stedfast Plumbing",
    firstName: "Eric",
    city: "Medford",
    niche: "plumbing",
    leadSlug: "stedfast-plumbing",
    origin: "https://rankbotapp.com",
    rating: 4.8,
    reviewCount: 19,
    now: winter,
  });
  assert.equal(mail.subject, "Quick preview for Stedfast Plumbing in Medford");
  assert.match(mail.body, /^Hey Eric,/);
  assert.match(mail.body, /pre-built website for Stedfast Plumbing—/);
  assert.doesNotMatch(mail.body, /\*\*/);
  assert.match(mail.html, /<strong>Stedfast Plumbing<\/strong>/);
  assert.match(mail.body, /4\.8 from 19 reviews/);
  assert.match(mail.body, /frozen-pipe warnings, emergency leak repairs, and water heater replacements/);
  assert.match(mail.body, /https:\/\/rankbotapp\.com\/t\/stedfast-plumbing/);
  assert.match(mail.body, /40-second walkthrough/);
  assert.doesNotMatch(mail.body, /\{[a-z_]+\}/);
  assert.doesNotMatch(fillProofFirstTemplate(PROOF_FIRST_EMAIL_SUBJECT, { businessName: "X" }), /\{/);
  assert.match(PROOF_FIRST_EMAIL_BODY, /\{gap_hook\}/);
});

test("trickle touch 1 alternates proof-first subjects A and B with fallback-safe city", () => {
  assert.equal(trickleSubjectAbGroup(0), "a");
  assert.equal(trickleSubjectAbGroup(1), "b");
  assert.equal(trickleSubjectVariantKey("a"), "proof_a");
  assert.equal(trickleSubjectVariantKey("b"), "proof_b");
  const a = plumbingTrickleTouch1Subject(
    { businessName: "Accurate Plumbing", city: "Medford", niche: "plumbing" },
    "a",
  );
  const b = plumbingTrickleTouch1Subject(
    { businessName: "Accurate Plumbing", city: "", niche: "plumbing" },
    "b",
  );
  assert.equal(a, "Quick preview for Accurate Plumbing in Medford");
  assert.match(b, /^Accurate Plumbing: 24\/7 booking \+ daily weather ads \(\$1 trial\)$/);
  assert.doesNotMatch(a, /\{/);
  assert.doesNotMatch(b, /\{/);
  assert.match(PROOF_FIRST_EMAIL_SUBJECT_B, /\{business_name\}/);
});

test("trycloudflare and production origins never ship a tunnel preview URL", () => {
  assert.equal(isOutreachDevTunnelOrigin("https://eng-seconds-sufficient-activity.trycloudflare.com"), true);
  assert.equal(outreachEmailOrigin("https://eng-seconds-sufficient-activity.trycloudflare.com"), OUTREACH_EMAIL_PUBLIC_ORIGIN);
  assert.equal(
    personalizedPreviewUrl({
      origin: "https://eng-seconds-sufficient-activity.trycloudflare.com",
      leadSlug: "accurate-plumbing",
    }),
    "https://rankbotapp.com/t/accurate-plumbing",
  );
  assert.equal(
    personalizedPreviewUrl({
      previewUrl: "https://eng-seconds-sufficient-activity.trycloudflare.com/t/accurate-plumbing",
    }),
    "https://rankbotapp.com/t/accurate-plumbing",
  );
  assert.equal(outreachEmailOrigin("https://axiom.example"), "https://axiom.example");
});
