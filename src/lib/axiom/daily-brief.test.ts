import assert from "node:assert/strict";
import test from "node:test";
import {
  BRIEF_FUNNELS,
  FUNNEL_CTA,
  briefCacheKey,
  briefDate,
  buildBriefDraft,
  buildDailyBrief,
  funnelForBrief,
  normalizeBriefNiche,
  normalizeRegion,
  seasonFor,
  summarizeCompetitors,
  summarizeWeather,
  upcomingOccasions,
} from "./daily-brief.ts";
import { funnelForSignal } from "./demand-radar.ts";

test("keys: region, niche and date normalize; cache key is stable", () => {
  assert.equal(normalizeRegion({ state: "or", zip: "97537-1234" }), "OR-975");
  assert.equal(normalizeRegion({ state: "Oregon" }), "OR");
  assert.equal(normalizeRegion({}), "US");
  assert.equal(normalizeBriefNiche("Plumbers"), "plumbing");
  assert.equal(normalizeBriefNiche("Emergency Drain Cleaning"), "plumbing");
  assert.equal(normalizeBriefNiche("electrician"), "electrical");
  assert.equal(normalizeBriefNiche(""), "plumbing");
  assert.equal(briefCacheKey({ region: "OR-975", niche: "plumbing", date: "2026-12-01" }), "v1|OR-975|plumbing|2026-12-01");
  assert.equal(briefDate(new Date("2026-12-02T06:00:00Z")), "2026-12-01"); // still Dec 1 in Pacific time
});

test("season respects mild-winter states", () => {
  assert.equal(seasonFor("2026-12-01", "OR").label, "winter freeze season");
  assert.equal(seasonFor("2026-12-01", "FL").label, "mild winter");
  assert.equal(seasonFor("2026-07-10", "OR").season, "summer");
});

test("occasions: computed dates within 14 days, niche-specific angle", () => {
  const nov = upcomingOccasions("2026-11-20", "plumbing");
  const thanksgiving = nov.find((o) => o.id === "thanksgiving");
  assert.ok(thanksgiving);
  assert.equal(thanksgiving.date, "2026-11-26"); // 4th Thursday
  assert.equal(thanksgiving.daysAway, 6);
  assert.match(thanksgiving.angle, /busiest drain day/);
  // Year rollover: New Year's is 4 days from Dec 28.
  assert.equal(upcomingOccasions("2026-12-28", "hvac").find((o) => o.id === "new_year")?.daysAway, 4);
  assert.equal(upcomingOccasions("2026-03-10", "plumbing").length, 0);
});

test("weather: offline never claims an event; live alerts map to a condition", () => {
  const offline = summarizeWeather(null, "winter freeze season");
  assert.deepEqual(
    { source: offline.source, condition: offline.condition, urgency: offline.urgency },
    { source: "offline", condition: "normal", urgency: 0 },
  );
  assert.equal(offline.headline, "Typical winter freeze season conditions");
  const live = summarizeWeather([{ event: "Wind Advisory" }, { event: "Hard Freeze Warning", headline: "Hard freeze tonight" }], "x");
  assert.equal(live.source, "noaa");
  assert.equal(live.condition, "freeze");
  assert.ok(live.urgency >= 70);
  assert.equal(summarizeWeather([], "x").headline, "No active weather alerts");
});

test("competitors: only manual entries count; counter angles describe our shop", () => {
  const none = summarizeCompetitors(null);
  assert.equal(none.source, "none");
  assert.equal(none.offers.length, 0);
  assert.ok(none.counterAngles.length >= 2);
  const manual = summarizeCompetitors([{ competitor: "Acme Rooter", offer: "$49 drain clearing" }, { offer: "   " }]);
  assert.equal(manual.source, "manual");
  assert.equal(manual.offers.length, 1);
  assert.match(manual.counterAngles[0], /no bait pricing/);
});

test("funnel precedence: weather > occasion this week > competitors > freeze season > proof", () => {
  const winterOR = { season: "winter" as const, mildWinter: false };
  const summerOR = { season: "summer" as const, mildWinter: false };
  const quiet = { urgency: 0 };
  const none = { source: "none" as const };
  assert.equal(funnelForBrief({ weather: { urgency: 90 }, occasions: [{ daysAway: 1 }], competitors: { source: "manual" }, season: summerOR }).funnel, "emergency");
  assert.equal(funnelForBrief({ weather: quiet, occasions: [{ daysAway: 3 }], competitors: { source: "manual" }, season: summerOR }).funnel, "seasonal_holiday");
  assert.equal(funnelForBrief({ weather: quiet, occasions: [{ daysAway: 12 }], competitors: { source: "manual" }, season: summerOR }).funnel, "counter_competitor");
  assert.equal(funnelForBrief({ weather: quiet, occasions: [], competitors: none, season: winterOR }).funnel, "seasonal_holiday");
  assert.equal(funnelForBrief({ weather: quiet, occasions: [], competitors: none, season: summerOR }).funnel, "proof_quote");
});

test("brief is deterministic for the same inputs", () => {
  const a = buildDailyBrief({ region: "OR-975", niche: "plumbing", date: "2026-11-24", weatherAlerts: null });
  const b = buildDailyBrief({ region: "OR-975", niche: "plumbing", date: "2026-11-24", weatherAlerts: null });
  assert.deepEqual(a, b);
  assert.equal(a.funnel, "seasonal_holiday"); // Thanksgiving in 2 days
  assert.ok(a.tileKeywords.includes("drain"));
});

test("every funnel has a matching booking/callback/quote CTA on the shop page", () => {
  assert.deepEqual(Object.keys(FUNNEL_CTA).sort(), [...BRIEF_FUNNELS].sort());
  assert.equal(FUNNEL_CTA.emergency.kind, "book");
  assert.equal(FUNNEL_CTA.counter_competitor.kind, "callback");
  assert.equal(FUNNEL_CTA.proof_quote.kind, "quote");
  const brief = buildDailyBrief({ region: "OR", niche: "plumbing", date: "2026-07-10", weatherAlerts: null });
  const draft = buildBriefDraft({ brief, shopName: "Eagle Plumbing", city: "Medford", slug: "eagle-plumbing", origin: "https://www.rankbotapp.com/", tileHeadline: "New fixtures, installed clean" });
  assert.equal(draft.funnel, "proof_quote");
  assert.equal(draft.cta.url, "https://www.rankbotapp.com/t/eagle-plumbing?ctx=proof&src=brief");
  assert.ok(draft.caption.includes("New fixtures, installed clean"));
  assert.ok(draft.caption.endsWith(draft.cta.url));
  assert.ok(!/weather|alert/i.test(draft.caption), "offline drafts never mention weather");
});

test("emergency drafts only exist with a live alert and name it", () => {
  const brief = buildDailyBrief({ region: "OR", niche: "plumbing", date: "2026-07-10", weatherAlerts: [{ event: "Flash Flood Warning" }] });
  assert.equal(brief.funnel, "emergency");
  const draft = buildBriefDraft({ brief, shopName: "Eagle Plumbing", slug: "eagle", origin: "https://x.test" });
  assert.match(draft.caption, /^Active alert: Flash Flood Warning\./);
  assert.ok(draft.cta.url.includes("emergency=1"));
});

test("weekly radar posts get a funnel tag too", () => {
  assert.equal(funnelForSignal({ signalType: "weather", urgencyScore: 90 }), "emergency");
  assert.equal(funnelForSignal({ signalType: "weather", urgencyScore: 40 }), "seasonal_holiday");
  assert.equal(funnelForSignal({ signalType: "holiday", urgencyScore: 50 }), "seasonal_holiday");
  assert.equal(funnelForSignal({ signalType: "seasonal", urgencyScore: 20 }, true), "proof_quote");
  assert.equal(funnelForSignal({ signalType: "manual", urgencyScore: 20 }), "proof_quote");
});
