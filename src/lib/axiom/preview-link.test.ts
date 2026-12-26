import assert from "node:assert/strict";
import test from "node:test";
import { compileBrandMark, rippleTheme, themeSurface } from "./brand-studio.ts";
import { connectStanding } from "./merchant-pricing.ts";
import { followUpBody, followUpSchedule } from "./funnel.ts";
import { SMS_TCPA_FOOTER } from "./legal-notices.ts";
import { isShopNiche } from "./types.ts";
import { REGIONAL_VERTICALS } from "./regional-roster.ts";
import {
  appendPreviewLink,
  resolveDemoNiche,
  bodyHasPreviewLink,
  isHomePreviewCounty,
  outreachDestination,
  previewNicheSlug,
  previewStyleId,
  previewThemeId,
  sameOriginPreviewPath,
  shouldSendUnactivatedFollowUp,
  tenantPreviewUrl,
  unactivatedFollowUpAt,
} from "./preview-link.ts";

const ORIGIN = "https://axiom.example";

test("demo slugs accept niche ids and film names such as auto-repair", () => {
  assert.equal(resolveDemoNiche("auto-repair"), "auto");
  assert.equal(resolveDemoNiche("auto_repair.mp4"), "auto");
  assert.equal(resolveDemoNiche("auto"), "auto");
  assert.equal(resolveDemoNiche("plumbing"), "plumbing");
  assert.equal(resolveDemoNiche("firewood"), "forestry");
  assert.equal(resolveDemoNiche("clinic"), null);
  assert.equal(resolveDemoNiche("practice"), null);
  assert.equal(resolveDemoNiche("advisor"), null);
  assert.equal(resolveDemoNiche("counsel"), null);
  assert.equal(resolveDemoNiche("consulting"), null);
  assert.equal(resolveDemoNiche("not-a-real-trade-xyz"), null);
});

test("unclaimed /t/{slug} redirects stay on the request host", () => {
  const tunnel = outreachDestination("https://eng-seconds-sufficient-activity.trycloudflare.com", {
    businessName: "Accurate Plumbing",
    tradeType: "plumbing",
    county: "Jackson County",
    leadSlug: "accurate-plumbing",
    leadId: "lead_cc1",
    city: "Medford",
  });
  const path = sameOriginPreviewPath(tunnel, "accurate-plumbing");
  assert.ok(path?.startsWith("/"));
  assert.doesNotMatch(path ?? "", /trycloudflare|https?:\/\//i);
  assert.equal(sameOriginPreviewPath("https://rankbotapp.com/t/accurate-plumbing", "accurate-plumbing"), null);
});

test("plumbing leads land on the production carousel with their business name", () => {
  const url = new URL(
    tenantPreviewUrl(ORIGIN, {
      businessName: "Rogue Rapid Plumbing",
      tradeType: "plumbing",
      county: "Lane County",
      leadSlug: "rogue-rapid-plumbing",
      leadId: "lead_rogue01",
      city: "Eugene",
      phone: "541-555-0100",
    }) ?? "",
  );
  assert.equal(url.pathname, "/");
  assert.equal(url.searchParams.get("trade"), "plumbing");
  assert.equal(url.searchParams.get("b"), "Rogue Rapid Plumbing");
  assert.equal(url.searchParams.get("lead_id"), "lead_rogue01");
  assert.equal(url.searchParams.get("city"), "Eugene");
  assert.equal(url.searchParams.get("phone"), "541-555-0100");
  assert.equal(url.searchParams.get("county"), "Lane County");
});

test("home counties get a personalized demo preview link", () => {
  for (const county of ["Jackson County", "josephine county", "DOUGLAS COUNTY"]) {
    const url = new URL(
      tenantPreviewUrl(ORIGIN, {
        businessName: "North Frame",
        tradeType: "Photography",
        county,
        leadSlug: "north-frame-medford",
        leadId: "lead_northframe01",
        city: "Medford",
      }) ?? "",
    );
    assert.equal(url.origin, ORIGIN);
    assert.equal(url.pathname, `/demo/${previewNicheSlug("Photography")}`);
    assert.equal(url.searchParams.get("preview"), "true");
    assert.equal(url.searchParams.get("business"), "North Frame");
    assert.equal(url.searchParams.get("b"), "north-frame-medford");
    assert.equal(url.searchParams.get("lead"), "lead_northframe01");
  }
  assert.equal(
    tenantPreviewUrl(ORIGIN, { businessName: "North Frame", tradeType: "Photography", county: "Grand County" }),
    null,
  );
  assert.equal(isHomePreviewCounty("Lane County"), false);
});

test("home-county outreach links carry the niche path and the lead id", () => {
  const url = new URL(
    outreachDestination(ORIGIN, {
      businessName: "North Frame",
      tradeType: "Photography",
      county: "Jackson County",
      leadSlug: "north-frame-medford",
      leadId: "lead_northframe01",
      city: "Medford",
    }),
  );
  assert.equal(url.pathname, `/demo/${previewNicheSlug("Photography")}`);
  assert.equal(url.searchParams.get("lead"), "lead_northframe01");
  assert.equal(url.searchParams.get("b"), "north-frame-medford");
  assert.equal(url.searchParams.get("city"), "Medford");
});

test("a lead outside the home region keeps the homepage funnel", () => {
  const url = new URL(
    outreachDestination(ORIGIN, {
      businessName: "Glass Eddy",
      tradeType: "Guide services",
      county: "Grand County",
      leadSlug: "glass-eddy",
      leadId: "lead_glasseddy01",
    }),
  );
  assert.equal(url.pathname, "/");
  assert.equal(url.searchParams.get("preview"), null);
  assert.equal(url.searchParams.get("b"), "glass-eddy");
  assert.equal(url.searchParams.get("lead"), "lead_glasseddy01");
});

test("clinic leads do not open the retired medical demo", () => {
  assert.equal(previewNicheSlug("Practice"), "contractor");
  assert.equal(previewNicheSlug("clinic", "Medical clinic"), "contractor");
  const url = new URL(
    tenantPreviewUrl(ORIGIN, {
      businessName: "Lane Practice",
      tradeType: "Practice",
      county: "Jackson County",
    }) ?? "",
  );
  assert.equal(url.pathname, "/demo/contractor");
});

test("advisor leads do not open the retired counsel demo", () => {
  assert.equal(previewNicheSlug("Advisor"), "contractor");
  assert.equal(previewNicheSlug("counsel", "Financial consulting"), "contractor");
  const url = new URL(
    tenantPreviewUrl(ORIGIN, {
      businessName: "Plain Counsel",
      tradeType: "Advisor",
      county: "Jackson County",
    }) ?? "",
  );
  assert.equal(url.pathname, "/demo/contractor");
});

test("every preloaded category resolves to a demo niche", () => {
  for (const vertical of REGIONAL_VERTICALS) {
    const niche = previewNicheSlug(vertical.category);
    assert.equal(isShopNiche(niche), true, vertical.category);
    const url = new URL(
      tenantPreviewUrl(ORIGIN, {
        businessName: `${vertical.craft} Shop`,
        tradeType: vertical.category,
        county: "Jackson County",
      }) ?? "",
    );
    if (niche === "plumbing") {
      assert.equal(url.pathname, "/");
      assert.equal(url.searchParams.get("trade"), "plumbing");
      assert.equal(url.searchParams.get("b"), `${vertical.craft} Shop`);
    } else if (url.pathname.startsWith("/t/")) {
      assert.match(url.pathname, /^\/t\/[a-z0-9-]+$/);
    } else {
      assert.equal(url.pathname, `/demo/${niche}`);
      assert.equal(url.searchParams.get("preview"), "true");
      assert.equal(url.searchParams.get("business"), `${vertical.craft} Shop`);
    }
  }
});

test("the preview link is appended once to email and SMS bodies", () => {
  const link = "https://axiom.example/demo/photo?preview=true&business=North+Frame";
  const once = appendPreviewLink("The page is ready.", link);
  assert.equal(once, `The page is ready.\n${link}`);
  assert.equal(appendPreviewLink(once, link), once);
  assert.equal(bodyHasPreviewLink(once), true);
  assert.equal(appendPreviewLink("", link), link);
  const withStop = appendPreviewLink(`The page is ready.\n\n${SMS_TCPA_FOOTER}`, link);
  assert.ok(withStop.indexOf(link) < withStop.indexOf("Reply STOP"));
  assert.ok(withStop.includes(SMS_TCPA_FOOTER));
});

test("unactivated follow-up is day 3 and skips claimed, opened, booked, or replied accounts", () => {
  const start = new Date("2026-10-05T12:00:00.000Z");
  assert.equal(unactivatedFollowUpAt(start), "2026-10-08T12:00:00.000Z");
  const plan = followUpSchedule(start);
  assert.equal(plan.find((step) => step.day === 3)?.scheduledAt, "2026-10-08T12:00:00.000Z");
  assert.match(followUpBody(3, "sms", { text: "", emailSubject: "", emailBody: "" }), /\{url\}/);
  assert.equal(shouldSendUnactivatedFollowUp({ step: 3, claimed: false, clicked: false }), true);
  assert.equal(shouldSendUnactivatedFollowUp({ step: 7, claimed: false, clicked: false }), true);
  assert.equal(shouldSendUnactivatedFollowUp({ step: 3, claimed: true, clicked: false }), false);
  assert.equal(shouldSendUnactivatedFollowUp({ step: 3, claimed: false, clicked: true }), false);
  assert.equal(shouldSendUnactivatedFollowUp({ step: 7, claimed: false, clicked: false, booked: true }), false);
  assert.equal(shouldSendUnactivatedFollowUp({ step: 7, claimed: false, clicked: false, replied: true }), false);
});

test("a preview link compiles a mark, a ripple theme, and a hero style", () => {
  const theme = rippleTheme(previewThemeId("North Frame"));
  assert.ok(theme);
  const mark = compileBrandMark("North Frame", "Photography · Medford", theme.accent);
  assert.match(mark.svg, /North Frame/);
  assert.equal(mark.svg.includes("<script>"), false);
  const surface = themeSurface(theme);
  assert.ok(surface["--glass-tint"]);
  assert.ok(surface["--ring-color"]);
  assert.ok(previewStyleId("North Frame"));
  assert.equal(previewThemeId("North Frame"), previewThemeId("North Frame"));
});

test("card charges stay locked until Stripe Connect is active", () => {
  assert.equal(connectStanding({ accountId: null, chargesEnabled: true }), "none");
  assert.equal(connectStanding({ accountId: "acct_123", chargesEnabled: false }), "pending");
  assert.equal(connectStanding({ accountId: "acct_123", chargesEnabled: true }), "active");
});
