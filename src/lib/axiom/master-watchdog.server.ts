import { getSql } from "@/lib/db";
import { env } from "@/lib/env.server";
import { evaluateDispatchGate } from "./autopilot-limits";
import { isReserved555Number } from "./demand-radar.ts";
import { readTreasurySnapshot } from "./growth-engine.server";
import {
  MAX_SOCIAL_POST_RETRIES,
  PLATFORM_CREDIT_FLOOR,
  STALLED_QUEUE_MINUTES,
  bucketWatchdogIncidents,
  canRetryFailedSocialPost,
  classifyBilling,
  classifyConversionStall,
  classifyHeroMedia,
  classifyTreasury,
  expiredOAuthNeedsReconnect,
  incidentFingerprint,
  isTwilioCarrierWatchdogCode,
  nextPublishRetryStamp,
  ownerBillingSms,
  ownerReconnectSms,
  type WatchdogIncidentDraft,
  type WatchdogSeverity,
  type WatchdogStatus,
  type WatchdogSubsystem,
} from "./master-watchdog.ts";
import { parseOutreachMode } from "./outreach-queue.ts";
import { resolvePublicAppOrigin } from "./public-app-url.ts";
import { isTwilioCarrierViolation } from "./self-correction.ts";

type Sql = Awaited<ReturnType<typeof getSql>>;

type ShopRow = {
  id: string;
  slug: string;
  name: string;
  niche: string;
  created_at: string | Date | null;
  hero_video_url: string | null;
  hero_image_url: string | null;
  hero_media_url?: string | null;
  owner_phone: string | null;
  notify_phone: string | null;
  notification_phone: string | null;
};

export type WatchdogSweepResult = {
  shops: number;
  opened: number;
  resolved: number;
  ownerSms: number;
  simulatedSms: number;
  skipped: number;
  tokensRefreshed: number;
  postsRetried: number;
};

function missingRelation(err: unknown): boolean {
  const message = err instanceof Error ? err.message : "";
  return /does not exist|undefined_table|undefined_column/i.test(message);
}

async function withSql<T>(run: (sql: Sql) => Promise<T>, fallback: T): Promise<T> {
  try {
    const sql = await getSql();
    return await run(sql);
  } catch (err) {
    if (missingRelation(err)) return fallback;
    throw err;
  }
}

function shopPhone(shop: ShopRow): string {
  return shop.notification_phone || shop.notify_phone || shop.owner_phone || "";
}

function shopAgeDays(createdAt: string | Date | null, now: Date): number {
  if (!createdAt) return 0;
  const ms = createdAt instanceof Date ? createdAt.getTime() : Date.parse(String(createdAt));
  if (!Number.isFinite(ms)) return 0;
  return Math.floor((now.getTime() - ms) / 86_400_000);
}

async function upsertIncident(sql: Sql, draft: WatchdogIncidentDraft): Promise<"opened" | "exists"> {
  const fingerprint = incidentFingerprint({
    shopId: draft.shopId,
    subsystem: draft.subsystem,
    diagnosisCode: draft.diagnosisCode,
  });
  const metadata = JSON.stringify({ ...(draft.metadata || {}), fingerprint });
  const existing = await sql<{ id: string }>`
    select id from watchdog_incidents
    where coalesce(shop_id, '') = ${draft.shopId || ""}
      and subsystem = ${draft.subsystem}
      and diagnosis_code = ${draft.diagnosisCode}
      and status in (${"open"}, ${"pending_owner"}, ${"escalated"})
    limit 1
  `.catch(() => []);
  if (existing[0]) return "exists";
  await sql`
    insert into watchdog_incidents (
      shop_id, subsystem, severity, diagnosis_code, summary, remediation_tier,
      action_taken, status, owner_magic_token, metadata
    ) values (
      ${draft.shopId},
      ${draft.subsystem},
      ${draft.severity},
      ${draft.diagnosisCode},
      ${draft.summary},
      ${draft.remediationTier},
      ${draft.actionTaken},
      ${draft.status},
      ${draft.ownerMagicToken ?? null},
      ${metadata}::jsonb
    )
  `;
  return "opened";
}

async function resolveIncident(
  sql: Sql,
  shopId: string | null,
  subsystem: WatchdogSubsystem,
  diagnosisCode: string,
  actionTaken: string,
): Promise<number> {
  const rows = await sql<{ id: string }>`
    update watchdog_incidents
    set status = ${"auto_resolved"},
        action_taken = ${actionTaken},
        resolved_at = now()
    where coalesce(shop_id, '') = ${shopId || ""}
      and subsystem = ${subsystem}
      and diagnosis_code = ${diagnosisCode}
      and status = ${"open"}
    returning id
  `.catch(() => []);
  return rows.length;
}

async function maybeOwnerSms(input: {
  shop: ShopRow;
  body: string;
  origin: string;
}): Promise<"sent" | "simulated" | "skipped"> {
  const phone = shopPhone(input.shop);
  if (!phone || isReserved555Number(phone)) return "skipped";
  const gate = evaluateDispatchGate({ now: new Date(), channel: "sms", purpose: "owner_ops" });
  if (!gate.allowed) return "skipped";
  if (parseOutreachMode(env("OUTREACH_MODE")) !== "live") return "simulated";
  const { notifyShop } = await import("./notify.server");
  await notifyShop(input.shop.id, {
    kind: "inquiry",
    subject: "Axiom ops",
    body: input.body,
  }).catch(() => undefined);
  return "sent";
}

async function loadActiveShops(sql: Sql): Promise<ShopRow[]> {
  return sql<ShopRow>`
    select id, slug, name, niche, created_at, hero_video_url, hero_image_url,
           owner_phone, notify_phone, notification_phone
    from shops
    where coalesce(is_showcase, false) = false
      and (
        owner_user_id is not null
        or coalesce(autopilot_active, false) = true
        or coalesce(ai_content_autopilot, false) = true
      )
    order by created_at desc nulls last
    limit 200
  `.catch(async (err) => {
    if (!missingRelation(err)) throw err;
    return sql<ShopRow>`
      select id, slug, name, niche, created_at, hero_video_url, hero_image_url,
             owner_phone, notify_phone, notification_phone
      from shops
      where coalesce(is_showcase, false) = false
      order by created_at desc nulls last
      limit 200
    `.catch(() => []);
  });
}

async function healSocial(sql: Sql, shop: ShopRow, origin: string, result: WatchdogSweepResult): Promise<void> {
  const accounts = await sql<{
    id: string;
    platform: string;
    status: string;
    token_expires_at: string | Date | null;
  }>`
    select id, platform, status, token_expires_at
    from shop_social_accounts
    where shop_id = ${shop.id}
  `.catch(() => []);

  const revoked = accounts.filter((row) => row.status === "revoked" || row.status === "needs_reauth");
  for (const account of revoked) {
    const { ownerReconnectUrl } = await import("./social-oauth.server");
    const platform = account.platform === "gbp" ? "gbp" : account.platform === "instagram" ? "instagram" : "facebook";
    const reconnect = ownerReconnectUrl({ origin, shopId: shop.id, platform });
    const sms = await maybeOwnerSms({
      shop,
      origin,
      body: ownerReconnectSms({ shopName: shop.name, reconnectUrl: reconnect.url }),
    });
    if (sms === "sent") result.ownerSms += 1;
    if (sms === "simulated") result.simulatedSms += 1;
    if (sms === "skipped") result.skipped += 1;
    const opened = await upsertIncident(sql, {
      shopId: shop.id,
      subsystem: "social_oauth",
      severity: "warning",
      diagnosisCode: `oauth_revoked_${platform}`,
      summary: `${platform} OAuth revoked — owner reconnect magic link`,
      remediationTier: 2,
      actionTaken: sms === "sent" ? "owner_ops_sms" : sms === "simulated" ? "sms_simulated" : "sms_held",
      status: "pending_owner",
      ownerMagicToken: reconnect.token,
      metadata: { platform, reconnectUrl: reconnect.url },
    });
    if (opened === "opened") result.opened += 1;
  }

  const failed = await sql<{
    id: string;
    caption: string;
    channels: unknown;
    asset_id: string | null;
    delivered: unknown;
    last_error: string;
    status: string;
  }>`
    select id, caption, channels, asset_id, delivered, last_error, status
    from shop_social_posts
    where shop_id = ${shop.id}
      and status in ('failed', 'queued')
      and coalesce(last_error, '') <> ''
    order by created_at asc
    limit 12
  `.catch(() => []);

  const { publishSocialPostForShop } = await import("./social-publish.server");
  for (const post of failed) {
    if (!canRetryFailedSocialPost(post.last_error)) {
      if (expiredOAuthNeedsReconnect(post.last_error) && revoked.length === 0) {
        const { ownerReconnectUrl } = await import("./social-oauth.server");
        const reconnect = ownerReconnectUrl({ origin, shopId: shop.id, platform: "facebook" });
        const sms = await maybeOwnerSms({
          shop,
          origin,
          body: ownerReconnectSms({ shopName: shop.name, reconnectUrl: reconnect.url }),
        });
        if (sms === "sent") result.ownerSms += 1;
        if (sms === "simulated") result.simulatedSms += 1;
        const opened = await upsertIncident(sql, {
          shopId: shop.id,
          subsystem: "social_oauth",
          severity: "warning",
          diagnosisCode: "oauth_revoked_facebook",
          summary: "Publish failed with revoked OAuth — owner reconnect",
          remediationTier: 2,
          actionTaken: sms === "sent" ? "owner_ops_sms" : "sms_simulated",
          status: "pending_owner",
          ownerMagicToken: reconnect.token,
        });
        if (opened === "opened") result.opened += 1;
      }
      continue;
    }
    const stamped = nextPublishRetryStamp(post.last_error);
    const published = await publishSocialPostForShop({
      shopId: shop.id,
      postId: post.id,
      caption: post.caption,
      channels: post.channels,
      assetId: post.asset_id,
      existing: post.delivered,
      origin,
    }).catch((err: unknown) => ({
      delivered: [],
      pending: [],
      lastError: err instanceof Error ? err.message : stamped,
    }));
    result.postsRetried += 1;
    if (published.lastError) {
      await sql`
        update shop_social_posts
        set last_error = ${nextPublishRetryStamp(published.lastError || stamped)}
        where id = ${post.id} and shop_id = ${shop.id}
      `.catch(() => undefined);
    } else {
      result.resolved += await resolveIncident(
        sql,
        shop.id,
        "social_oauth",
        "social_post_retry",
        `retried post ${post.id}`,
      );
      const opened = await upsertIncident(sql, {
        shopId: shop.id,
        subsystem: "social_oauth",
        severity: "info",
        diagnosisCode: `social_post_retried_${post.id}`,
        summary: `Transient failed post retried (max ${MAX_SOCIAL_POST_RETRIES})`,
        remediationTier: 1,
        actionTaken: "retry_publish",
        status: "auto_resolved",
        metadata: { postId: post.id },
      });
      if (opened === "opened") result.opened += 1;
      await sql`
        update watchdog_incidents
        set status = ${"auto_resolved"}, resolved_at = now()
        where shop_id = ${shop.id} and diagnosis_code = ${`social_post_retried_${post.id}`}
      `.catch(() => undefined);
    }
  }
}

async function healTwilio(sql: Sql, result: WatchdogSweepResult): Promise<void> {
  const carrier = await sql<{ error_code: string; n: number }>`
    select error_code, count(*)::int as n
    from outreach_telemetry_logs
    where provider = ${"twilio"}
      and created_at > now() - interval '24 hours'
      and error_code in ('30007', '30034')
    group by error_code
  `.catch(async () => {
    const rows = await sql<{ error_code: string; event_type: string }>`
      select error_code, event_type
      from outreach_telemetry_logs
      where provider = ${"twilio"} and created_at > now() - interval '24 hours'
      limit 200
    `.catch(() => []);
    const counts = new Map<string, number>();
    for (const row of rows) {
      if (
        isTwilioCarrierWatchdogCode(row.error_code) ||
        isTwilioCarrierViolation({ eventType: row.event_type, errorCode: row.error_code })
      ) {
        counts.set(row.error_code || "30007", (counts.get(row.error_code || "30007") || 0) + 1);
      }
    }
    return [...counts.entries()].map(([error_code, n]) => ({ error_code, n }));
  });

  for (const row of carrier) {
    if (!row.n) continue;
    const opened = await upsertIncident(sql, {
      shopId: null,
      subsystem: "twilio",
      severity: "critical",
      diagnosisCode: `carrier_${row.error_code}`,
      summary: `Twilio carrier ${row.error_code} x${row.n} in 24h — escalate to /master`,
      remediationTier: 3,
      actionTaken: "master_alert",
      status: "escalated",
      metadata: { count: row.n },
    });
    if (opened === "opened") result.opened += 1;
  }

  const stalled = await sql<{ n: number }>`
    select count(*)::int as n
    from outreach_queue
    where status = ${"pending"}
      and scheduled_for < now() - (${STALLED_QUEUE_MINUTES} * interval '1 minute')
  `.catch(() => [{ n: 0 }]);
  if (Number(stalled[0]?.n || 0) > 0) {
    const opened = await upsertIncident(sql, {
      shopId: null,
      subsystem: "twilio",
      severity: "critical",
      diagnosisCode: "outbound_queue_stalled",
      summary: `${stalled[0]?.n} outbound messages stalled > ${STALLED_QUEUE_MINUTES}m`,
      remediationTier: 3,
      actionTaken: "master_alert",
      status: "escalated",
    });
    if (opened === "opened") result.opened += 1;
  }
}

async function healStorefront(sql: Sql, shop: ShopRow, result: WatchdogSweepResult, now: Date): Promise<void> {
  const hero = classifyHeroMedia({
    heroVideoUrl: shop.hero_video_url,
    heroImageUrl: shop.hero_image_url,
    heroMediaUrl: shop.hero_media_url,
    niche: shop.niche,
  });
  if (hero.broken) {
    await sql`
      update shops
      set hero_video_url = ${hero.fallbackUrl},
          hero_background_loop = ${hero.fallbackUrl}
      where id = ${shop.id}
    `.catch(async () => {
      await sql`update shops set hero_video_url = ${hero.fallbackUrl} where id = ${shop.id}`.catch(() => undefined);
    });
    const opened = await upsertIncident(sql, {
      shopId: shop.id,
      subsystem: "storefront",
      severity: "warning",
      diagnosisCode: hero.reason || "missing_hero",
      summary: `Hero media repaired with verified niche loop`,
      remediationTier: 1,
      actionTaken: `fallback:${hero.fallbackUrl}`,
      status: "auto_resolved",
      metadata: { fallbackUrl: hero.fallbackUrl },
    });
    if (opened === "opened") result.opened += 1;
    result.resolved += 1;
  }

  const bookings = await sql<{ n: number }>`
    select count(*)::int as n from appointments
    where shop_id = ${shop.id}
      and created_at > now() - interval '14 days'
  `.catch(() => [{ n: 0 }]);
  if (
    classifyConversionStall({
      shopAgeDays: shopAgeDays(shop.created_at, now),
      bookingsLastWindow: Number(bookings[0]?.n || 0),
    })
  ) {
    const opened = await upsertIncident(sql, {
      shopId: shop.id,
      subsystem: "storefront",
      severity: "critical",
      diagnosisCode: "conversion_stall",
      summary: "No bookings in 14 days — conversion stall flagged on /master",
      remediationTier: 3,
      actionTaken: "master_alert",
      status: "escalated",
    });
    if (opened === "opened") result.opened += 1;
  }
}

async function healStripe(sql: Sql, shop: ShopRow, origin: string, result: WatchdogSweepResult): Promise<void> {
  const billing = await sql<{
    status: string | null;
    stripe_connect_status: string | null;
    stripe_charges_enabled: boolean | null;
    stripe_account_id: string | null;
  }>`
    select status, stripe_connect_status, stripe_charges_enabled, stripe_account_id
    from shop_billing where shop_id = ${shop.id} limit 1
  `.catch(() => []);
  const row = billing[0];
  if (!row) return;
  const classified = classifyBilling({
    status: row.status,
    stripeConnectStatus: row.stripe_connect_status,
    stripeChargesEnabled: row.stripe_charges_enabled,
    stripeAccountId: row.stripe_account_id,
  });
  if (!classified.diagnosis) return;
  const billingUrl = `${origin.replace(/\/$/, "")}/${shop.slug}/admin/billing`;
  const sms = await maybeOwnerSms({
    shop,
    origin,
    body: ownerBillingSms({ shopName: shop.name, billingUrl, kind: classified.diagnosis }),
  });
  if (sms === "sent") result.ownerSms += 1;
  if (sms === "simulated") result.simulatedSms += 1;
  if (sms === "skipped") result.skipped += 1;
  const opened = await upsertIncident(sql, {
    shopId: shop.id,
    subsystem: "stripe",
    severity: "warning",
    diagnosisCode: classified.diagnosis,
    summary: classified.summary,
    remediationTier: 2,
    actionTaken: sms === "sent" ? "owner_ops_sms" : sms === "simulated" ? "sms_simulated" : "sms_held",
    status: "pending_owner",
    metadata: { billingUrl },
  });
  if (opened === "opened") result.opened += 1;
}

async function healTreasury(sql: Sql, result: WatchdogSweepResult): Promise<void> {
  const snap = await readTreasurySnapshot().catch(() => null);
  const credits = await sql<{ n: number }>`
    select coalesce(sum(balance), 0)::int as n from shop_ai_credits
  `.catch(() => [{ n: PLATFORM_CREDIT_FLOOR }]);
  const classified = classifyTreasury({
    pause: Boolean(snap?.paused || snap?.pause),
    reason: snap?.reason,
    totalSpendCents: snap?.totalSpendCents,
    totalDailyCapCents: snap?.totalDailyCapCents,
    platformCreditBalance: Number(credits[0]?.n || 0),
  });
  if (!classified.alert) return;
  const opened = await upsertIncident(sql, {
    shopId: null,
    subsystem: "treasury",
    severity: "critical",
    diagnosisCode: classified.diagnosis,
    summary: classified.summary,
    remediationTier: 3,
    actionTaken: "master_alert",
    status: "escalated",
    metadata: {
      totalSpendCents: snap?.totalSpendCents ?? 0,
      credits: Number(credits[0]?.n || 0),
    },
  });
  if (opened === "opened") result.opened += 1;
}

export async function runWatchdogSweep(originHint?: string): Promise<WatchdogSweepResult> {
  const origin = resolvePublicAppOrigin(originHint);
  const result: WatchdogSweepResult = {
    shops: 0,
    opened: 0,
    resolved: 0,
    ownerSms: 0,
    simulatedSms: 0,
    skipped: 0,
    tokensRefreshed: 0,
    postsRetried: 0,
  };
  const now = new Date();
  try {
    const { refreshExpiringSocialTokens } = await import("./social-publish.server");
    const tokens = await refreshExpiringSocialTokens().catch(() => ({ refreshed: 0, failed: 0 }));
    result.tokensRefreshed = tokens.refreshed;
  } catch {
    /* optional on empty snapshots */
  }

  await withSql(async (sql) => {
    const shops = await loadActiveShops(sql);
    result.shops = shops.length;
    await healTwilio(sql, result);
    await healTreasury(sql, result);
    for (const shop of shops) {
      await healSocial(sql, shop, origin, result);
      await healStorefront(sql, shop, result, now);
      await healStripe(sql, shop, origin, result);
    }
    return result;
  }, result);
  return result;
}

export type WatchdogIncidentRow = {
  id: string;
  shop_id: string | null;
  subsystem: WatchdogSubsystem;
  severity: WatchdogSeverity;
  diagnosis_code: string;
  summary: string;
  remediation_tier: number;
  action_taken: string;
  status: WatchdogStatus;
  owner_magic_token: string | null;
  created_at: string;
  resolved_at: string | null;
  shop_name?: string | null;
  shop_slug?: string | null;
};

export async function listWatchdogIncidents(limit = 60): Promise<WatchdogIncidentRow[]> {
  return withSql(async (sql) => {
    return sql<WatchdogIncidentRow>`
      select w.id::text as id, w.shop_id, w.subsystem, w.severity, w.diagnosis_code, w.summary,
             w.remediation_tier, w.action_taken, w.status, w.owner_magic_token,
             w.created_at::text as created_at, w.resolved_at::text as resolved_at,
             s.name as shop_name, s.slug as shop_slug
      from watchdog_incidents w
      left join shops s on s.id = w.shop_id
      order by w.created_at desc
      limit ${limit}
    `.catch(() => []);
  }, []);
}

export async function readMasterWatchdog(request: Request) {
  const { assertAutopilotDesk } = await import("./autopilot.server");
  await assertAutopilotDesk(request);
  const incidents = await listWatchdogIncidents();
  const drafts: WatchdogIncidentDraft[] = incidents.map((row) => ({
    shopId: row.shop_id,
    subsystem: row.subsystem,
    severity: row.severity,
    diagnosisCode: row.diagnosis_code,
    summary: row.summary,
    remediationTier: (row.remediation_tier === 2 || row.remediation_tier === 3 ? row.remediation_tier : 1) as 1 | 2 | 3,
    actionTaken: row.action_taken,
    status: row.status,
  }));
  return { incidents, buckets: bucketWatchdogIncidents(drafts) };
}

export async function runMasterWatchdog(request: Request) {
  const { assertAutopilotDesk } = await import("./autopilot.server");
  await assertAutopilotDesk(request);
  const origin = new URL(request.url).origin;
  const sweep = await runWatchdogSweep(origin);
  const desk = await readMasterWatchdog(request);
  return { ...desk, sweep };
}
