import "server-only";
import type { Sql } from "@/lib/db";
import { selectSituationCreative, type SituationCreativePack, type SituationRouterInput } from "./situation-creative-router";

function missingColumn(err: unknown): boolean {
  const message = err instanceof Error ? err.message : "";
  return /undefined_column|does not exist/i.test(message);
}

async function weatherFreezeActive(sql: Sql, zip: string, niche: string): Promise<boolean> {
  if (!zip) return false;
  try {
    const rows = await sql<{ n: number }>`
      select count(*)::int as n from local_demand_signals
      where zip_code = ${zip.slice(0, 10)}
        and lower(niche) = ${niche.slice(0, 40).toLowerCase()}
        and signal_type = 'weather'
        and coalesce(expires_at, now() + interval '1 hour') > now()
        and (headline ilike '%freeze%' or summary ilike '%freeze%' or summary ilike '%frozen%')
    `;
    return (rows[0]?.n ?? 0) > 0;
  } catch (err) {
    if (missingColumn(err)) return false;
    throw err;
  }
}

async function dispatchSlotsOpen(sql: Sql, shopId: string): Promise<boolean | undefined> {
  try {
    const rows = await sql<{ pending: number }>`
      select count(*)::int as pending from appointments
      where shop_id = ${shopId}
        and coalesce(is_simulated, false) = false
        and status in ('pending', 'confirmed')
        and starts_at >= date_trunc('day', now())
        and starts_at < date_trunc('day', now()) + interval '1 day'
    `;
    const pending = rows[0]?.pending ?? 0;
    const cap = 8;
    return pending < cap;
  } catch {
    return undefined;
  }
}

export type StorefrontSituationBundle = {
  creative: SituationCreativePack;
  routerInput: SituationRouterInput;
};

export async function loadStorefrontSituationBundle(opts: {
  sql: Sql;
  shopId: string;
  slug: string;
  tradeNiche: string;
  zipCode?: string;
  query: Record<string, string | undefined>;
}): Promise<StorefrontSituationBundle> {
  const routerInput: SituationRouterInput = {
    tradeNiche: opts.tradeNiche,
    querySituation: opts.query.situation ?? opts.query.situation_tag,
    utmCampaign: opts.query.utm_campaign,
    channel: opts.query.channel,
    weatherFreezeActive: await weatherFreezeActive(opts.sql, opts.zipCode ?? "", opts.tradeNiche),
    dispatchSlotsOpen: await dispatchSlotsOpen(opts.sql, opts.shopId),
    missedCallRecovery: opts.query.channel === "sms_missed" || opts.query.channel === "voice_missed",
    agedQuoteFollowUp: opts.query.ctx === "quote" || opts.query.situation === "aged_quote",
    completedJobProof: opts.query.ctx === "proof",
  };
  const creative = selectSituationCreative(routerInput);
  return { creative, routerInput };
}