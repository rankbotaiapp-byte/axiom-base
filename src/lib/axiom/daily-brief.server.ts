/**
 * Daily brief: cache + live inputs + draft staging. Never sends anything and never calls
 * a paid API. Live weather is NOAA's free alerts feed, used only on Vercel production
 * (or when DAILY_BRIEF_LIVE_WEATHER=1); everywhere else the brief is built offline.
 */
import { getSql } from "@/lib/db";
import { newId } from "@/lib/utils";
import { shopCity } from "./avatar";
import { NOAA_ALERTS_URL, mintApprovalToken, zipFromAddress } from "./demand-radar.ts";
import {
  briefCacheKey,
  briefDate,
  buildDailyBrief,
  normalizeBriefNiche,
  normalizeRegion,
  stateOfRegion,
  type CompetitorOfferInput,
  type DailyBrief,
  type WeatherAlertInput,
} from "./daily-brief.ts";
import { planShopDraft, type TileUsage } from "./collage-pick.ts";
import { resolvePublicAppOrigin } from "./public-app-url.ts";

type Sql = Awaited<ReturnType<typeof getSql>>;

export function liveWeatherEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.DAILY_BRIEF_LIVE_WEATHER === "0") return false;
  if (env.DAILY_BRIEF_LIVE_WEATHER === "1") return true;
  return env.VERCEL === "1" && env.NODE_ENV === "production";
}

/** NOAA active alerts for one state. `null` = no live data (offline fallback). */
export async function fetchAreaAlerts(state: string, fetcher: typeof fetch = fetch): Promise<WeatherAlertInput[] | null> {
  if (!/^[A-Z]{2}$/.test(state) || state === "US") return null;
  try {
    const res = await fetcher(`${NOAA_ALERTS_URL}?area=${state}`, {
      headers: { Accept: "application/geo+json", "User-Agent": "AxiomDailyBrief/1.0 (rankbotapp.com)" },
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { features?: Array<{ properties?: { event?: string; headline?: string; severity?: string } }> };
    return (body.features ?? [])
      .map((f) => ({ event: f.properties?.event ?? "", headline: f.properties?.headline ?? "", severity: f.properties?.severity ?? "" }))
      .filter((a) => a.event);
  } catch {
    return null;
  }
}

async function loadCompetitorOffers(sql: Sql, region: string, niche: string, date: string): Promise<CompetitorOfferInput[]> {
  const rows = await sql<{ competitor: string; offer: string; observed_on: string }>`
    select competitor, offer, observed_on::text
    from local_competitor_offers
    where niche = ${niche}
      and region in (${region}, ${stateOfRegion(region)})
      and observed_on >= (${date}::date - 45)
      and (expires_on is null or expires_on >= ${date}::date)
    order by observed_on desc
    limit 5
  `.catch(() => [] as { competitor: string; offer: string; observed_on: string }[]);
  return rows.map((r) => ({ competitor: r.competitor, offer: r.offer, observedOn: r.observed_on }));
}

const memory = new Map<string, DailyBrief>();

export type BriefDeps = {
  sql?: Sql | null;
  fetcher?: typeof fetch;
  live?: boolean;
};

/** Brief for (region, niche, date): memory → DB cache → build (+ store). */
export async function getDailyBrief(
  input: { state?: string | null; zip?: string | null; niche?: string | null; date?: string },
  deps: BriefDeps = {},
): Promise<DailyBrief> {
  const region = normalizeRegion({ state: input.state, zip: input.zip });
  const niche = normalizeBriefNiche(input.niche);
  const date = input.date ?? briefDate();
  const cacheKey = briefCacheKey({ region, niche, date });
  const hit = memory.get(cacheKey);
  if (hit) return hit;

  const sql = deps.sql === undefined ? await getSql().catch(() => null) : deps.sql;
  if (sql) {
    const rows = await sql<{ payload: DailyBrief }>`
      select payload from daily_briefs where cache_key = ${cacheKey} limit 1
    `.catch(() => [] as { payload: DailyBrief }[]);
    const stored = rows[0]?.payload;
    if (stored && stored.cacheKey === cacheKey) {
      memory.set(cacheKey, stored);
      return stored;
    }
  }

  const live = deps.live ?? liveWeatherEnabled();
  const alerts = live ? await fetchAreaAlerts(stateOfRegion(region), deps.fetcher) : null;
  const offers = sql ? await loadCompetitorOffers(sql, region, niche, date) : [];
  const brief = buildDailyBrief({ region, niche, date, weatherAlerts: alerts, competitorOffers: offers });
  memory.set(brief.cacheKey, brief);
  if (sql) {
    await sql`
      insert into daily_briefs (cache_key, region, niche, brief_date, payload)
      values (${brief.cacheKey}, ${region}, ${niche}, ${date}::date, ${JSON.stringify(brief)}::jsonb)
      on conflict (cache_key) do nothing
    `.catch(() => undefined);
  }
  return brief;
}

/* ------------------------------------------------------------------ */
/* Staging                                                             */
/* ------------------------------------------------------------------ */

type ShopRow = { id: string; slug: string; name: string; niche: string | null; address: string | null };

export type StageResult = {
  shops: number;
  staged: number;
  skipped: Record<string, number>;
  briefs: number;
};

/**
 * One funnel-tagged draft per shop per day into shop_social_posts (pending_approval).
 * The existing magic-link approval (loadApprovalPack / applyApprovalAction) approves them;
 * one approval token per shop is reused so a single link covers everything waiting.
 */
export async function stageDailyBriefDrafts(opts: { origin?: string; now?: Date; dryRun?: boolean } = {}): Promise<StageResult> {
  const origin = resolvePublicAppOrigin(opts.origin) || "https://www.rankbotapp.com";
  const sql = await getSql();
  const date = briefDate(opts.now);
  const shops = await sql<ShopRow>`
    select id, slug, name, niche, address from shops
    where slug is not null
      and slug not like ${"axiom-verify-%"}
      and slug not like ${"e2e-%"}
      and coalesce(test_run_id, '') = ''
    order by created_at desc
    limit 48
  `.catch(() => [] as ShopRow[]);

  const result: StageResult = { shops: shops.length, staged: 0, skipped: {}, briefs: 0 };
  const seenBriefs = new Set<string>();
  const skip = (reason: string) => {
    result.skipped[reason] = (result.skipped[reason] ?? 0) + 1;
  };

  for (const shop of shops) {
    const address = shop.address || "";
    const state = address.match(/\b([A-Z]{2})\b(?=\s*\d{5}|\s*$)/)?.[1] || address.match(/\b([A-Z]{2})\b/)?.[1] || "";
    const niche = normalizeBriefNiche(shop.niche || shop.slug);
    const brief = await getDailyBrief({ state, zip: zipFromAddress(address), niche, date }, { sql });
    if (!seenBriefs.has(brief.cacheKey)) {
      seenBriefs.add(brief.cacheKey);
      result.briefs += 1;
    }

    const counts = await sql<{ pending: number; today: number }>`
      select
        count(*) filter (where status = 'pending_approval' and brief_key <> '')::int as pending,
        count(*) filter (where brief_key = ${brief.cacheKey})::int as today
      from shop_social_posts where shop_id = ${shop.id}
    `.catch(() => [{ pending: 0, today: 0 }]);
    const usage = await sql<{ tile_id: string; used_at: string }>`
      select tile_id, used_at::text from collage_tile_usage
      where scope = ${shop.id} and used_at > now() - interval '60 days'
    `.catch(() => [] as { tile_id: string; used_at: string }[]);

    const plan = planShopDraft({
      shop: { id: shop.id, name: shop.name, slug: shop.slug, city: shopCity(address, ""), niche },
      brief,
      usage: usage.map((u): TileUsage => ({ tileId: u.tile_id, usedAt: u.used_at })),
      pendingBriefDrafts: counts[0]?.pending ?? 0,
      stagedToday: counts[0]?.today ?? 0,
      origin,
    });
    if (plan.action === "skip") {
      skip(plan.reason);
      continue;
    }
    if (opts.dryRun) {
      result.staged += 1;
      continue;
    }

    const existingToken = await sql<{ approval_token: string }>`
      select approval_token from shop_social_posts
      where shop_id = ${shop.id} and status = 'pending_approval' and approval_token <> ''
      order by created_at desc limit 1
    `.catch(() => [] as { approval_token: string }[]);
    const token = existingToken[0]?.approval_token || mintApprovalToken();
    const postId = newId("soc");
    const scheduledFor = new Date(Date.parse(`${date}T16:00:00Z`) + 86_400_000).toISOString(); // next day ~9am PT
    try {
      await sql`
        insert into shop_social_posts (
          id, shop_id, asset_id, caption, channels, status, created_at,
          scheduled_for, seasonal_theme, source_video_hash, approval_token,
          funnel, cta_kind, cta_label, cta_url, tile_id, image_url, brief_key
        ) values (
          ${postId}, ${shop.id}, ${plan.pick.tile.id}, ${plan.draft.caption},
          ${JSON.stringify(["facebook", "instagram", "gbp"])}, ${"pending_approval"}, now(),
          ${scheduledFor}, ${brief.funnel}, ${`brief:${brief.cacheKey}`}, ${token},
          ${plan.draft.funnel}, ${plan.draft.cta.kind}, ${plan.draft.cta.label}, ${plan.draft.cta.url},
          ${plan.pick.tile.id}, ${plan.pick.url}, ${brief.cacheKey}
        )
      `;
    } catch {
      skip("insert_failed");
      continue;
    }
    await sql`
      insert into collage_tile_usage (id, scope, tile_id, funnel, post_id)
      values (${newId("ctu")}, ${shop.id}, ${plan.pick.tile.id}, ${plan.draft.funnel}, ${postId})
    `.catch(() => undefined);
    result.staged += 1;
  }
  return result;
}
