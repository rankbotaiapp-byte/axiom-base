import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import {
  defaultPlumbingLandingLead,
  LANDING_NEUTRAL_BADGE,
  landingPreviewPath,
  landingPreviewUrl,
  parseLandingLeadQuery,
  plumbingHeroBadge,
  plumbingTrustLabels,
  shouldUseLandingPreview,
} from "./landing-preview.ts";
import { resolveLandingCriticalCtaLabel } from "./landing-critical-offer.ts";

const landingHtml = () => readFileSync(join(process.cwd(), "public", "landing-v2.html"), "utf8");

test("plumber outreach urls land on the production carousel with name, phone, city, and trade", () => {
  const path = landingPreviewPath({
    leadId: "lead_miller01",
    leadSlug: "miller-plumbing-medford",
    businessName: "Miller Plumbing",
    phone: "541-555-0192",
    city: "Medford",
  });
  const url = new URL(path, "https://axiom.example/");
  assert.equal(url.pathname, "/");
  assert.equal(url.searchParams.get("lead_id"), "lead_miller01");
  assert.equal(url.searchParams.get("niche"), "plumbing");
  assert.equal(url.searchParams.get("biz"), "Miller Plumbing");
  assert.equal(url.searchParams.get("phone"), "541-555-0192");
  assert.equal(url.searchParams.get("city"), "Medford");
  const named = new URL(landingPreviewUrl("https://axiom.example/", { businessName: "Miller Plumbing", city: "Medford" }));
  assert.equal(named.origin, "https://axiom.example");
  assert.equal(named.searchParams.get("niche"), "plumbing");
  assert.equal(named.searchParams.get("biz"), "Miller Plumbing");
  assert.equal(named.searchParams.get("city"), "Medford");
});

test("unverified plumber records never advertise licensed or 24/7 badges", () => {
  assert.equal(shouldUseLandingPreview("Emergency Plumbing"), true);
  assert.equal(shouldUseLandingPreview("barber"), false);
  assert.equal(plumbingHeroBadge(false), LANDING_NEUTRAL_BADGE);
  assert.deepEqual([...plumbingTrustLabels(false)], ["Fast Local Dispatch", "Upfront Pricing"]);
  assert.equal(plumbingHeroBadge(true), "24/7 Emergency · Instant dispatch");
  assert.ok(!plumbingTrustLabels(false).some((label) => /licensed|24\/7/i.test(label)));
});

test("landing lead lookup accepts lead_id or slug", () => {
  assert.deepEqual(parseLandingLeadQuery({ lead_id: "lead_abc123" }), { leadId: "lead_abc123", slug: "" });
  assert.deepEqual(parseLandingLeadQuery({ slug: "miller-plumbing" }), { leadId: "", slug: "miller-plumbing" });
  assert.deepEqual(parseLandingLeadQuery({ slug: "Miller Plumbing" }), { leadId: "", slug: "" });
});

test("unknown landing slugs use an unverified plumbing preview", () => {
  assert.deepEqual(defaultPlumbingLandingLead("test-plumbing"), {
    id: "",
    slug: "test-plumbing",
    businessName: "",
    phone: "",
    email: "",
    city: "",
    trade: "plumbing",
    licenseVerified: false,
  });
});

test("landing CTAs use plain-English unlock labels", () => {
  const html = landingHtml();
  assert.match(html, /Start my \$1 preview/);
  assert.match(html, /See my shop/);
  assert.doesNotMatch(html, /Enter Axiom Studio/);
  assert.equal(resolveLandingCriticalCtaLabel(""), "Start my $1 preview");
  assert.equal(resolveLandingCriticalCtaLabel("Miller Plumbing"), "Start Miller Plumbing for $1");
});

test("landing hero pillar and HELP copy stay trade-floor plain", () => {
  const html = landingHtml();
  assert.match(html, /Posts for you on Facebook &amp; Google/);
  assert.match(html, /Tap HELP on the demo/);
});

test("compare-card plumbing media points to assets in public/media", () => {
  const html = landingHtml();
  assert.match(html, /poster="\/media\/plumbing-emergency-hero\.jpg"/);
  assert.match(html, /<source src="\/media\/plumbing-emergency-hero\.mp4"/);
  assert.ok(existsSync(join(process.cwd(), "public", "media", "plumbing-emergency-hero.jpg")));
  assert.ok(existsSync(join(process.cwd(), "public", "media", "plumbing-emergency-hero.mp4")));
});

test("landing carousel maps fishing_guide and hunting_guide to static hero demos", () => {
  const html = readFileSync(join(process.cwd(), "public", "landing-v2.html"), "utf8");
  assert.match(html, /function resolveQueryTrade\(/);
  assert.match(html, /QS\.get\('trade'\) \|\| QS\.get\('niche'\)/);
  assert.ok(existsSync(join(process.cwd(), "public", "demos", "fishing", "index.html")));
  assert.ok(existsSync(join(process.cwd(), "public", "demos", "hunting", "index.html")));
  const fishing = readFileSync(join(process.cwd(), "public", "demos", "fishing", "index.html"), "utf8");
  const hunting = readFileSync(join(process.cwd(), "public", "demos", "hunting", "index.html"), "utf8");
  assert.match(fishing, /\/media\/fishing-default-hero\.mp4/);
  assert.match(hunting, /\/media\/hunting-guide-default\.mp4/);
  assert.doesNotMatch(html, /rogue-river-fishing\?embed=1/);
});
