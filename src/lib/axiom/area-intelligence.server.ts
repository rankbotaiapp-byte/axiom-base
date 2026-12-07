import "server-only";

import { getSql } from "@/lib/db";
import { shopCity } from "./avatar";
import {
  buildCompetitorBrief,
  buildHolidayBrief,
  buildWeatherBrief,
  celsiusToF,
  collageHooksFromBrief,
  contractorSummaryLine,
  kmhToMph,
  mmToInches,
  lacksOnlineBooking,
  parseUsStateFromAddress,
  type AreaCoords,
  type AreaStatusBrief,
  type AreaWeatherDay,
} from "./area-intelligence.ts";
import { normalizeDemandNiche, zipFromAddress, type DemandNiche } from "./demand-radar.ts";
import { tradeTypeMatchersForNiche, type OutreachNicheId } from "./outreach-niche-batch";

const OPEN_METEO_FORECAST = "https://api.open-meteo.com/v1/forecast";
const OPEN_METEO_GEO = "https://geocoding-api.open-meteo.com/v1/search";
const NAGER_HOLIDAYS = "https://date.nager.at/api/v3/PublicHolidays";

export type TenantAreaInput = {
  city: string;
  state: string;
  county?: string;
  niche: DemandNiche;
  lat?: number | null;
  lng?: number | null;
  zipCode?: string;
  address?: string;
};

type ForecastDaily = {
  time?: string[];
  temperature_2m_max?: number[];
  temperature_2m_min?: number[];
  precipitation_sum?: number[];
  wind_gusts_10m_max?: number[];
};

async function geocodeCity(city: string, state: string): Promise<AreaCoords | null> {
  const name = `${city}, ${state}, United States`;
  const url = `${OPEN_METEO_GEO}?name=${encodeURIComponent(name)}&count=1&language=en&format=json`;
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) return null;
  const body = (await res.json()) as { results?: Array<{ latitude: number; longitude: number }> };
  const row = body.results?.[0];
  if (!row) return null;
  return { lat: row.latitude, lng: row.longitude };
}

async function fetchOpenMeteoDaily(coords: AreaCoords, forecastDays = 14): Promise<AreaWeatherDay[]> {
  const params = new URLSearchParams({
    latitude: String(coords.lat),
    longitude: String(coords.lng),
    daily: "temperature_2m_max,temperature_2m_min,precipitation_sum,wind_gusts_10m_max",
    temperature_unit: "celsius",
    precipitation_unit: "mm",
    wind_speed_unit: "kmh",
    timezone: "auto",
    forecast_days: String(forecastDays),
  });
  const res = await fetch(`${OPEN_METEO_FORECAST}?${params}`, { signal: AbortSignal.timeout(12_000) });
  if (!res.ok) return [];
  const body = (await res.json()) as { daily?: ForecastDaily };
  const daily = body.daily;
  if (!daily?.time?.length) return [];
  const days: AreaWeatherDay[] = [];
  for (let i = 0; i < daily.time.length; i++) {
    days.push({
      date: daily.time[i]!,
      tempMinF: celsiusToF(daily.temperature_2m_min?.[i] ?? 0),
      tempMaxF: celsiusToF(daily.temperature_2m_max?.[i] ?? 0),
      precipitationIn: mmToInches(daily.precipitation_sum?.[i] ?? 0),
      windGustMph: kmhToMph(daily.wind_gusts_10m_max?.[i] ?? 0),
    });
  }
  return days;
}

async function fetchUsHolidays(year: number): Promise<Array<{ date: string; localName: string; name: string }>> {
  const res = await fetch(`${NAGER_HOLIDAYS}/${year}/US`, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) return [];
  const body = (await res.json()) as Array<{ date: string; localName: string; name: string }>;
  return Array.isArray(body) ? body : [];
}

type CompetitorRow = {
  website: string | null;
  has_website: boolean | null;
  review_score: number | null;
};

async function loadLocalCompetitors(input: {
  city: string;
  county: string;
  state: string;
  niche: DemandNiche;
}): Promise<{ count: number; avgReviewScore: number | null; withoutOnlineBooking: number }> {
  const sql = await getSql();
  const matchers = tradeTypeMatchersForNiche(input.niche as OutreachNicheId);
  const cityKey = input.city.trim().toLowerCase();
  const countyKey = input.county.trim().toLowerCase();
  const stateKey = input.state.trim().toUpperCase();
  const rows = await sql<CompetitorRow>`
    select website, has_website, review_score
    from preloaded_leads
    where coalesce(active, true) = true
      and upper(btrim(state)) = ${stateKey}
      and (
        (${cityKey} <> '' and lower(btrim(city)) = ${cityKey})
        or (${countyKey} <> '' and lower(btrim(county)) = ${countyKey})
      )
      and (
        lower(btrim(niche)) = ${input.niche}
        or trade_type = any(${matchers}::text[])
      )
    limit 200
  `.catch(() => [] as CompetitorRow[]);
  let ratingSum = 0;
  let ratingCount = 0;
  let withoutOnlineBooking = 0;
  for (const row of rows) {
    const score = row.review_score != null ? Number(row.review_score) : null;
    if (score != null && Number.isFinite(score)) {
      ratingSum += score;
      ratingCount += 1;
    }
    if (lacksOnlineBooking(row.website, row.has_website)) withoutOnlineBooking += 1;
  }
  return {
    count: rows.length,
    avgReviewScore: ratingCount ? Math.round((ratingSum / ratingCount) * 10) / 10 : null,
    withoutOnlineBooking,
  };
}

export async function buildAreaStatusBrief(input: TenantAreaInput, now = new Date()): Promise<AreaStatusBrief> {
  const city = input.city.trim() || "Local";
  const state = input.state.trim().toUpperCase() || "OR";
  const county = (input.county ?? "").trim();
  const niche = input.niche;
  let coords: AreaCoords | null =
    input.lat != null && input.lng != null && Number.isFinite(input.lat) && Number.isFinite(input.lng)
      ? { lat: input.lat, lng: input.lng }
      : null;
  if (!coords) coords = await geocodeCity(city, state).catch(() => null);
  const daily = coords ? await fetchOpenMeteoDaily(coords).catch(() => []) : [];
  const weather = buildWeatherBrief({ days: daily.length ? daily : syntheticQuietWeek(now) });
  const holidaysRaw = await fetchUsHolidays(now.getUTCFullYear()).catch(() => []);
  const holidays = buildHolidayBrief({ now, publicHolidays: holidaysRaw, niche });
  const compStats = await loadLocalCompetitors({ city, county, state, niche });
  const competitors = buildCompetitorBrief({
    city,
    county,
    state,
    niche,
    count: compStats.count,
    avgReviewScore: compStats.avgReviewScore,
    withoutOnlineBooking: compStats.withoutOnlineBooking,
  });
  const brief: AreaStatusBrief = {
    generatedAt: now.toISOString(),
    city,
    state,
    county,
    niche,
    coords,
    weather,
    holidays,
    competitors,
    hooks: [],
    contractorSummary: "",
  };
  brief.hooks = collageHooksFromBrief(brief);
  brief.contractorSummary = contractorSummaryLine(brief);
  return brief;
}

function syntheticQuietWeek(now: Date): AreaWeatherDay[] {
  return Array.from({ length: 7 }, (_, index) => {
    const d = new Date(now.getTime() + (index + 1) * 86_400_000);
    const iso = d.toISOString().slice(0, 10);
    return { date: iso, tempMinF: 38, tempMaxF: 52, precipitationIn: 0.05, windGustMph: 18 };
  });
}

export async function buildAreaStatusBriefForShop(slug: string): Promise<AreaStatusBrief | null> {
  const clean = slug.trim().toLowerCase();
  if (!clean) return null;
  const sql = await getSql();
  const rows = await sql<{ niche: string | null; address: string | null }>`
    select niche, address from shops where slug = ${clean} limit 1
  `.catch(() => []);
  const shop = rows[0];
  if (!shop) return null;
  const address = shop.address || "";
  const city = shopCity(address);
  const state = parseUsStateFromAddress(address);
  const niche = normalizeDemandNiche(shop.niche || clean);
  const leadRows = await sql<{ county: string | null; lat: number | null; lng: number | null }>`
    select county, lat, lng from preloaded_leads where lead_slug = ${clean} limit 1
  `.catch(() => []);
  const lead = leadRows[0];
  const county = lead?.county ? String(lead.county) : "";
  return buildAreaStatusBrief({
    city,
    state,
    county,
    niche,
    lat: lead?.lat ?? null,
    lng: lead?.lng ?? null,
    zipCode: zipFromAddress(address),
    address,
  });
}