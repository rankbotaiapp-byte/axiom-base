import assert from "node:assert/strict";
import test from "node:test";
import {
  buildCompetitorBrief,
  buildHolidayBrief,
  buildWeatherBrief,
  contractorSummaryLine,
  planCollageWeek,
  type AreaStatusBrief,
  type AreaWeatherDay,
} from "./area-intelligence.ts";

const southernOregonFreezeWeek: AreaWeatherDay[] = [
  { date: "2026-12-04", tempMinF: 26, tempMaxF: 41, precipitationIn: 0.1, windGustMph: 22 },
  { date: "2026-12-05", tempMinF: 24, tempMaxF: 38, precipitationIn: 0.05, windGustMph: 28 },
  { date: "2026-12-06", tempMinF: 22, tempMaxF: 36, precipitationIn: 0, windGustMph: 18 },
];

test("Southern Oregon plumbing brief shapes freeze + competitor hooks", () => {
  const weather = buildWeatherBrief({ days: southernOregonFreezeWeek });
  assert.match(weather.headline, /Freeze/i);
  const holidays = buildHolidayBrief({
    now: new Date("2026-12-03T18:00:00.000Z"),
    publicHolidays: [],
    niche: "plumbing",
  });
  const competitors = buildCompetitorBrief({
    city: "Medford",
    county: "Jackson",
    state: "OR",
    niche: "plumbing",
    count: 14,
    avgReviewScore: 4.1,
    withoutOnlineBooking: 14,
  });
  assert.ok(competitors.gaps.some((row) => /no instant online booking/i.test(row)));
  const brief: AreaStatusBrief = {
    generatedAt: "2026-12-03T18:00:00.000Z",
    city: "Medford",
    state: "OR",
    county: "Jackson",
    niche: "plumbing",
    coords: { lat: 42.3265, lng: -122.8756 },
    weather,
    holidays,
    competitors,
    hooks: [],
    contractorSummary: "",
  };
  brief.hooks = [weather.headline, competitors.gaps[0]!];
  brief.contractorSummary = contractorSummaryLine(brief);
  assert.match(brief.contractorSummary, /Freeze/i);
  const week = planCollageWeek(brief, 7);
  assert.equal(week.length, 7);
  assert.ok(week.some((slot) => slot.collageCategory === "emergency" || slot.seasonalTheme.includes("freeze")));
  assert.match(week[0]!.postDate, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(week[0]!.occasionRank, 1);
});