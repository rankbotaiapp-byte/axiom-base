import "server-only";
import type { Sql } from "@/lib/db";
import {
  evaluatePublishingApprovalGate,
  inferApprovalStateFromLegacyStatus,
  isApprovalState,
  socialPostChannelKind,
} from "./publishing-approval-gate";
import type { RevenueDistributionSnapshot, RevenueFunnelMetrics, ReactivationDraft } from "./revenue-distribution";

function missingColumn(err: unknown): boolean {
  const message = err instanceof Error ? err.message : "";
  return /undefined_column|does not exist/i.test(message);
}

function rate(num: number, den: number): number | null {
  if (den <= 0) return null;
  return Math.round((num / den) * 1000) / 1000;
}

async function readFunnelMetrics(sql: Sql): Promise<RevenueFunnelMetrics> {
  let creativeImpressions = 0;
  let creativeClicks = 0;
  let bookingsAttributed = 0;
  let payoutCentsCollected = 0;
  try {
    const imp = await sql<{ n: number }>`
      select count(*)::int as n from shop_storefront_pulse
      where created_at >= now() - interval '30 days' and kind = 'view'
    `;
    creativeImpressions = imp[0]?.n ?? 0;
    const clk = await sql<{ n: number }>`
      select count(*)::int as n from shop_storefront_pulse
      where created_at >= now() - interval '30 days'
        and kind in ('tap_call', 'service_select', 'book_start')
    `;
    creativeClicks = clk[0]?.n ?? 0;
  } catch (err) {
    if (!missingColumn(err)) throw err;
  }
  try {
    const bookings = await sql<{ n: number }>`
      select count(*)::int as n from appointments
      where created_at >= now() - interval '30 days'
        and coalesce(is_simulated, false) = false
        and attribution_json is not null
        and attribution_json::text not in ('null', '{}')
        and coalesce(attribution_json->>'campaign_id', attribution_json->>'utm_campaign', '') <> ''
    `;
    bookingsAttributed = bookings[0]?.n ?? 0;
    const pay = await sql<{ cents: number }>`
      select coalesce(sum(coalesce(payment_cents, 0)), 0)::int as cents from appointments
      where created_at >= now() - interval '30 days'
        and coalesce(is_simulated, false) = false
        and coalesce(payment_status, '') in ('paid', 'captured', 'complete', 'processing')
    `;
    payoutCentsCollected = pay[0]?.cents ?? 0;
  } catch (err) {
    if (!missingColumn(err)) throw err;
  }
  return {
    creativeImpressions,
    creativeClicks,
    bookingsAttributed,
    payoutCentsCollected,
    clickToBookRate: rate(bookingsAttributed, creativeClicks),
    bookToPayoutRate: rate(payoutCentsCollected > 0 ? bookingsAttributed : 0, bookingsAttributed),
  };
}

export async function readRevenueDistributionSnapshot(sql: Sql): Promise<RevenueDistributionSnapshot | null> {
  try {
    const metrics = await readFunnelMetrics(sql);
    const posts = await sql<{
      id: string;
      shop_id: string;
      slug: string;
      name: string;
      caption: string;
      channels: string;
      status: string;
      approval_state: string | null;
      media_qa_passed: boolean | null;
      situation_tag: string | null;
      channel: string | null;
      campaign_id: string | null;
      ad_spend_cap_cents: number | null;
    }>`
      select p.id, p.shop_id, s.slug, s.name, p.caption, p.channels, p.status,
             p.approval_state, p.media_qa_passed, p.situation_tag, p.channel, p.campaign_id,
             p.ad_spend_cap_cents
      from shop_social_posts p
      join shops s on s.id = p.shop_id
      where p.approval_state in ('draft', 'approved', 'blocked')
         or lower(p.status) in ('draft', 'pending_approval', 'queued')
      order by p.created_at desc
      limit 24
    `;

    const publishingQueue = posts.map((row) => {
      const approvalState = isApprovalState(String(row.approval_state ?? ""))
        ? (row.approval_state as import("./publishing-approval-gate").ApprovalState)
        : inferApprovalStateFromLegacyStatus(row.status);
      const channelKind = socialPostChannelKind(row.channels || "[]");
      const gate = evaluatePublishingApprovalGate({
        approvalState,
        mediaQaPassed: Boolean(row.media_qa_passed),
        channelKind,
        ownerApproved: approvalState === "approved",
        adSpendCapCents: row.ad_spend_cap_cents ?? 0,
        plannedSpendCents: row.ad_spend_cap_cents ?? 0,
      });
      const blockers: string[] = [];
      if (!gate.ok) blockers.push(gate.reason);
      return {
        shopSlug: row.slug,
        businessName: row.name,
        situationTag: String(row.situation_tag ?? "").trim(),
        channel: String(row.channel ?? channelKind).trim(),
        campaignId: String(row.campaign_id ?? "").trim(),
        approvalState,
        mediaQaPassed: Boolean(row.media_qa_passed),
        blockers,
      };
    });

    const dormant = await sql<{ slug: string; name: string; last_at: string | null }>`
      select s.slug, s.name, max(a.created_at)::text as last_at
      from shops s
      left join appointments a on a.shop_id = s.id and coalesce(a.is_simulated, false) = false
      where s.is_showcase = false and s.owner_user_id is not null
      group by s.slug, s.name
      having max(a.created_at) < now() - interval '45 days' or max(a.created_at) is null
      order by max(a.created_at) nulls first
      limit 8
    `.catch(() => []);

    const reactivationDrafts: ReactivationDraft[] = dormant.map((row, i) => ({
      id: `reactivate-${row.slug}-${i}`,
      shopSlug: row.slug,
      title: `Reactivation — ${row.name}`,
      body: "Dormant customers: draft aged-quote follow-up SMS stays in draft until QA + owner sign-off.",
      situationTag: "aged_quote_followup",
    }));

    let postJobReviewTriggers = 0;
    try {
      const reviews = await sql<{ n: number }>`
        select count(*)::int as n from appointments
        where coalesce(is_simulated, false) = false
          and status in ('complete', 'completed', 'done')
          and updated_at >= now() - interval '7 days'
      `;
      postJobReviewTriggers = reviews[0]?.n ?? 0;
    } catch {
      postJobReviewTriggers = 0;
    }

    return { metrics, publishingQueue, reactivationDrafts, postJobReviewTriggers };
  } catch (err) {
    if (missingColumn(err)) return null;
    throw err;
  }
}