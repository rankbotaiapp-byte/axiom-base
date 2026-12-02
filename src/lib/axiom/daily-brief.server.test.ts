import assert from "node:assert/strict";
import test from "node:test";
import { fetchAreaAlerts, getDailyBrief, liveWeatherEnabled } from "./daily-brief.server.ts";

test("live weather only on Vercel production or explicit opt-in", () => {
  assert.equal(liveWeatherEnabled({ NODE_ENV: "test" } as NodeJS.ProcessEnv), false);
  assert.equal(liveWeatherEnabled({ NODE_ENV: "development" } as NodeJS.ProcessEnv), false);
  assert.equal(liveWeatherEnabled({ NODE_ENV: "production", VERCEL: "1" } as NodeJS.ProcessEnv), true);
  assert.equal(liveWeatherEnabled({ NODE_ENV: "production", VERCEL: "1", DAILY_BRIEF_LIVE_WEATHER: "0" } as NodeJS.ProcessEnv), false);
  assert.equal(liveWeatherEnabled({ NODE_ENV: "development", DAILY_BRIEF_LIVE_WEATHER: "1" } as NodeJS.ProcessEnv), true);
});

test("NOAA alerts: state-scoped URL, parsed events, null on failure", async () => {
  const urls: string[] = [];
  const ok = (async (url: string) => {
    urls.push(url);
    return Response.json({ features: [{ properties: { event: "Winter Storm Warning", headline: "Snow" } }, { properties: {} }] });
  }) as unknown as typeof fetch;
  assert.deepEqual(await fetchAreaAlerts("OR", ok), [{ event: "Winter Storm Warning", headline: "Snow", severity: "" }]);
  assert.equal(urls[0], "https://api.weather.gov/alerts/active?area=OR");
  const down = (async () => new Response("no", { status: 503 })) as unknown as typeof fetch;
  assert.equal(await fetchAreaAlerts("OR", down), null);
  const throws = (async () => {
    throw new Error("offline");
  }) as unknown as typeof fetch;
  assert.equal(await fetchAreaAlerts("OR", throws), null);
  assert.equal(await fetchAreaAlerts("US", ok), null); // no state → no call
  assert.equal(urls.length, 1);
});

test("offline brief needs no DB and no network, and is cached per key", async () => {
  let calls = 0;
  const spy = (async () => {
    calls += 1;
    return Response.json({ features: [] });
  }) as unknown as typeof fetch;
  const a = await getDailyBrief({ state: "OR", zip: "97537", niche: "plumber", date: "2026-11-24" }, { sql: null, live: false, fetcher: spy });
  assert.equal(a.cacheKey, "v1|OR-975|plumbing|2026-11-24");
  assert.equal(a.weather.source, "offline");
  assert.equal(a.competitors.source, "none");
  assert.equal(calls, 0);
  const live = await getDailyBrief({ state: "OR", zip: "97537", niche: "plumbing", date: "2026-11-24" }, { sql: null, live: true, fetcher: spy });
  assert.equal(live, a, "same key comes from the in-memory cache");
  assert.equal(calls, 0);
});
