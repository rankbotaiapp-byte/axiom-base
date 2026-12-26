import "server-only";
import { getSql } from "@/lib/db";
import { assertMasterDesk } from "./business-lookup.server";
import { firstLeadBillingAlert } from "./master-dashboard";
import { readTreasuryHealth, readVendorRunway } from "./master-treasury.server";
import { listWatchdogIncidents } from "./master-watchdog.server";
import { readContentQueue } from "./master-content-queue.server";
import { resolvePublicAppOrigin } from "./public-app-url";
import type { FounderCockpitSnapshot, FounderInboxCard, FounderMoneyMetrics } from "./founder-cockpit";

export type { FounderCockpitSnapshot, FounderInboxCard, FounderMoneyMetrics };

function missingRelation(err: unknown): boolean {
  const message = err instanceof Error ? err.message : "";
  return /does not exist|undefined_column|undefined_table/i.test(message);
}

function looksLikeTestShop(slug: string, name: string): boolean {
  const s = `${slug} ${name}`.toLowerCase();
  return (
    s.includes("canary") ||
    s.includes("test_run") ||
    s.includes("verifier") ||
    s.startsWith("shop_canary") ||
    /\b555\b/.test(s)
  );
}

async function readMoneyMetrics(realShopsOnly: boolean): Promise<FounderMoneyMetrics> {
  const sql = await getSql();
  let trialsActive = 0;
  let payingMonthly = 0;
  try {
    const rows = await sql<{ slug: string; name: string; status: string | null; plan: string | null }>`
      select s.slug, s.name, b.status, b.plan
      from shops s
      left join shop_billing b on b.shop_id = s.id
      where s.is_showcase = false and s.owner_user_id is not null
    `;
    for (const row of rows) {
      if (realShopsOnly && looksLikeTestShop(row.slug, row.name)) continue;
      const status = (row.status ?? "").toLowerCase();
      const plan = (row.plan ?? "").toLowerCase();
      if (status === "trialing") trialsActive += 1;
      else if (status === "active" && !plan.includes("lifetime")) payingMonthly += 1;
    }
  } catch (err) {
    if (!missingRelation(err)) throw err;
  }

  let jobsBooked30Days = 0;
  let estimatedClientCashCents = 0;
  try {
    const jobs = await sql<{ n: number }>`
      select count(*)::int as n from appointments
      where created_at >= now() - interval '30 days'
        and coalesce(is_simulated, false) = false
    `;
    jobsBooked30Days = jobs[0]?.n ?? 0;
    const cash = await sql<{ cents: number }>`
      select coalesce(sum(coalesce(payment_cents, 0)), 0)::int as cents from appointments
      where created_at >= now() - interval '30 days'
        and coalesce(is_simulated, false) = false
        and coalesce(payment_status, '') in ('paid', 'captured', 'complete')
    `;
    estimatedClientCashCents = cash[0]?.cents ?? 0;
  } catch (err) {
    if (!missingRelation(err)) throw err;
  }

  return { trialsActive, payingMonthly, jobsBooked30Days, estimatedClientCashCents };
}

async function buildInbox(request: Request, origin: string): Promise<FounderInboxCard[]> {
  const cards: FounderInboxCard[] = [];

  try {
    const runway = await readVendorRunway(request);
    for (const vendor of runway.vendors) {
      if (vendor.status !== "red" && vendor.status !== "yellow") continue;
      cards.push({
        id: `vendor-${vendor.vendorId}`,
        kind: "vendor",
        title: `${vendor.label} balance is low`,
        body: vendor.statusLabel || "Top up before texts or posts stall.",
        primaryLabel: vendor.vendorId === "twilio" ? "Add Money on Twilio ↗" : `Add Money on ${vendor.label} ↗`,
        secondaryLabel: "I Paid It — Hide Alert",
        externalHref: vendor.billingUrl,
        vendorId: vendor.vendorId,
      });
    }
  } catch {
    // runway optional when treasury desk locked
  }

  const sql = await getSql();
  try {
    const billingRows = await sql<{
      slug: string;
      name: string;
      status: string | null;
      first_lead_activation_reason: string | null;
    }>`
      select s.slug, s.name, b.status, b.first_lead_activation_reason
      from shops s
      join shop_billing b on b.shop_id = s.id
      where s.is_showcase = false
        and (b.status = 'past_due' or b.first_lead_activation_reason like 'stripe_create_failed:%'
             or b.first_lead_activation_reason like 'missing_saved_payment_method%')
      order by s.updated_at desc nulls last
      limit 12
    `;
    for (const row of billingRows) {
      if (looksLikeTestShop(row.slug, row.name)) continue;
      cards.push({
        id: `billing-${row.slug}`,
        kind: "billing",
        title: `Payment issue — ${row.name}`,
        body:
          row.status === "past_due"
            ? "Their card did not go through. Their site may be limited until billing is fixed."
            : firstLeadBillingAlert(row.first_lead_activation_reason)
              ? "We could not start billing after their first real lead."
              : "Billing needs a manual retry.",
        primaryLabel: "Try Charging Card Again",
        secondaryLabel: "Pause Their Site",
        shopSlug: row.slug,
      });
    }
  } catch (err) {
    if (!missingRelation(err)) throw err;
  }

  try {
    const queue = await readContentQueue(sql, origin, "pending_review");
  const dayAgoIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const oldPosts = await sql<{ id: string; shop_id: string; slug: string | null; caption: string }>`
      select p.id, p.shop_id, s.slug, p.caption
      from shop_social_posts p
      left join shops s on s.id = p.shop_id
      where p.status in ('pending_review','pending_approval','draft','pending')
        and p.created_at < ${dayAgoIso}::timestamptz
      order by p.created_at asc
      limit 8
    `.catch(() => []);
    for (const post of oldPosts) {
      cards.push({
        id: `approval-${post.id}`,
        kind: "approval",
        title: `Post waiting more than a day — ${post.slug || "a shop"}`,
        body: (post.caption || "Social post").slice(0, 160),
        primaryLabel: "View the Post",
        secondaryLabel: "Text Them a Reminder",
        postId: post.id,
        shopId: post.shop_id,
        shopSlug: post.slug ?? undefined,
      });
    }
    if (oldPosts.length === 0) {
      for (const post of queue.items.slice(0, 3)) {
        cards.push({
          id: `approval-${post.postId}`,
          kind: "approval",
          title: `Post needs your OK — ${post.slug || "a shop"}`,
          body: (post.caption || "Social post").slice(0, 160),
          primaryLabel: "View the Post",
          secondaryLabel: "Text Them a Reminder",
          postId: post.postId,
          shopId: post.shopId,
          shopSlug: post.slug || undefined,
        });
      }
    }
  } catch {
    // content queue optional
  }

  try {
    const incidents = await listWatchdogIncidents(40);
    const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
    for (const row of incidents) {
      if (row.status === "auto_resolved") continue;
      const sub = (row.subsystem || "").toLowerCase();
      if (!sub.includes("pulse") && !sub.includes("booking") && !sub.includes("publish")) continue;
      const created = Date.parse(String(row.created_at));
      if (Number.isFinite(created) && created < dayAgo) continue;
      cards.push({
        id: `pulse-${row.id}`,
        kind: "pulse",
        title: row.shop_name || row.shop_slug || "A shop",
        body: row.summary || "Something failed on a live page or booking step.",
        primaryLabel: "See Details",
        secondaryLabel: "Mark Fixed",
        shopSlug: row.shop_slug ?? undefined,
        shopId: row.shop_id ?? undefined,
        incidentId: row.id,
      });
    }
  } catch {
    // watchdog optional
  }

  return cards.slice(0, 24);
}

const EMPTY_MONEY: FounderMoneyMetrics = {
  trialsActive: 0,
  payingMonthly: 0,
  jobsBooked30Days: 0,
  estimatedClientCashCents: 0,
};

export async function readFounderCockpitSnapshot(
  request: Request,
  opts?: { realShopsOnly?: boolean },
): Promise<FounderCockpitSnapshot> {
  await assertMasterDesk(request);
  const origin = resolvePublicAppOrigin(new URL(request.url).origin);
  let money = EMPTY_MONEY;
  let inbox: FounderInboxCard[] = [];
  try {
    money = await readMoneyMetrics(opts?.realShopsOnly !== false);
  } catch {
    money = EMPTY_MONEY;
  }
  try {
    inbox = await buildInbox(request, origin);
  } catch {
    inbox = [];
  }

  let smokeCohort: FounderCockpitSnapshot["smokeCohort"] = null;
  let revenueLoop: FounderCockpitSnapshot["revenueLoop"] = null;
  try {
    const sql = await getSql();
    const { readSmokeCohortSnapshot } = await import("./smoke-test-cohort.server");
    smokeCohort = await readSmokeCohortSnapshot(sql, origin);
    if (smokeCohort) {
      for (const shop of smokeCohort.shops) {
        if (!shop.blockers.length) continue;
        inbox.unshift({
          id: `smoke-blocker-${shop.leadSlug}`,
          kind: "approval",
          title: `Smoke test — ${shop.businessName}`,
          body: shop.blockers.join(" · "),
          primaryLabel: "Open storefront preview ↗",
          externalHref: `${origin}/t/${encodeURIComponent(shop.leadSlug)}`,
          shopSlug: shop.leadSlug,
        });
      }
    }
    const { readRevenueDistributionSnapshot } = await import("./revenue-distribution.server");
    revenueLoop = await readRevenueDistributionSnapshot(sql);
    if (revenueLoop) {
      for (const row of revenueLoop.publishingQueue) {
        if (!row.blockers.length) continue;
        inbox.unshift({
          id: `revenue-blocker-${row.shopSlug}-${row.campaignId || row.situationTag}`,
          kind: "approval",
          title: `Publishing — ${row.businessName}`,
          body: row.blockers.join(" · "),
          primaryLabel: "Open shop ↗",
          externalHref: `${origin}/t/${encodeURIComponent(row.shopSlug)}`,
          shopSlug: row.shopSlug,
        });
      }
      for (const draft of revenueLoop.reactivationDrafts.slice(0, 4)) {
        inbox.push({
          id: draft.id,
          kind: "approval",
          title: draft.title,
          body: draft.body,
          primaryLabel: "Preview reactivation draft",
          shopSlug: draft.shopSlug,
        });
      }
      if (revenueLoop.postJobReviewTriggers > 0) {
        inbox.push({
          id: "post-job-review-triggers",
          kind: "approval",
          title: "Post-job review & referral triggers",
          body: `${revenueLoop.postJobReviewTriggers} completed jobs this week — queue review SMS + referral ask (draft until approved).`,
          primaryLabel: "Acknowledge",
        });
      }
    }
  } catch {
    smokeCohort = null;
    revenueLoop = null;
  }

  return { money, inbox, smokeCohort, revenueLoop };
}

/** Lightweight health for traffic lights (database already probed in treasury-health). */
export async function probeDatabaseOk(): Promise<boolean> {
  try {
    const sql = await getSql();
    await sql`select 1 as ok`;
    return true;
  } catch {
    return false;
  }
}

export async function readFounderHealthLights(request: Request): Promise<{
  database: "green" | "yellow" | "red";
  autoTasks: "green" | "yellow" | "red";
}> {
  const dbOk = await probeDatabaseOk();
  let autoTasks: "green" | "yellow" | "red" = dbOk ? "yellow" : "red";
  try {
    const { readOutboundEngine } = await import("./outbound-engine.server");
    const shot = (await readOutboundEngine(request)) as {
      engine?: { paused?: boolean; cronEnabled?: boolean };
    };
    const paused = Boolean(shot.engine?.paused);
    const cron = shot.engine?.cronEnabled !== false;
    if (!paused && cron) autoTasks = "green";
    else if (!paused) autoTasks = "yellow";
    else autoTasks = "red";
  } catch {
    autoTasks = dbOk ? "yellow" : "red";
  }
  return {
    database: dbOk ? "green" : "red",
    autoTasks,
  };
}

export async function readTreasuryHealthSafe(): Promise<Awaited<ReturnType<typeof readTreasuryHealth>>> {
  try {
    return await readTreasuryHealth();
  } catch {
    const { fallbackTreasuryHealth } = await import("./master-treasury.server");
    return fallbackTreasuryHealth();
  }
}