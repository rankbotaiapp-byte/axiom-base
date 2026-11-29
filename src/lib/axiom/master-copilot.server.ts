import { createOpenAI } from "@ai-sdk/openai";
import { generateText, jsonSchema, stepCountIs, type Tool } from "ai";
import { getSql } from "@/lib/db";
import {
  clampBriefingHours,
  clampErrorLimit,
  formatFactsBriefing,
  isCopilotActionId,
  parseCopilotIntent,
  proposeCopilotAction,
  redactSecrets,
  rootCauseForFailedPost,
  rootCauseForTwilio,
  type CopilotActionId,
  type ProposedCopilotAction,
} from "./master-copilot.ts";

function missingRelation(err: unknown): boolean {
  const message = err instanceof Error ? err.message : "";
  return /does not exist|undefined_table|undefined_column/i.test(message);
}

async function countOf(query: Promise<{ n: number }[]>): Promise<number> {
  try {
    const rows = await query;
    const n = Number(rows[0]?.n ?? 0);
    return Number.isFinite(n) ? n : 0;
  } catch (err) {
    if (missingRelation(err)) return 0;
    throw err;
  }
}

export type ExecutiveBriefing = {
  hours: number;
  shops: { active: number; trialing: number; paid: number };
  booked: { leads: number; appointments: number; appointmentRequests: number };
  outreach: { sent: number; failed: number; replies: number; smsDelivered: number };
  stripe: {
    dollarUnlocks: number;
    mrrActive: number;
    revenueCents: number;
    conversionNote: string;
  };
  cron: { lastOutreachSentAt: string | null; lastWatchdogAt: string | null; deadLetters: number };
  watchdogOpen: number;
  negativeReviewHolds: number;
};

export async function getExecutiveBriefing(hours = 24): Promise<ExecutiveBriefing> {
  const windowHours = clampBriefingHours(hours);
  const sql = await getSql();
  const window = `${windowHours} hours`;

  const [active, trialing, paid, leads, appts, requests, sent, failed, replies, sms, unlocks, mrr, revenue, dead, watchdog, holds, lastSent, lastWatch] =
    await Promise.all([
      countOf(sql<{ n: number }>`select count(*)::int as n from shops where coalesce(is_showcase, false) = false and owner_user_id is not null`),
      countOf(
        sql<{ n: number }>`
          select count(*)::int as n from shops s
          left join shop_billing b on b.shop_id = s.id
          where coalesce(s.is_showcase, false) = false
            and lower(coalesce(b.status, '')) in ('trialing', 'trial', 'unlocked')
        `,
      ),
      countOf(
        sql<{ n: number }>`
          select count(*)::int as n from shops s
          join shop_billing b on b.shop_id = s.id
          where coalesce(s.is_showcase, false) = false
            and lower(coalesce(b.status, '')) in ('active', 'paid')
        `,
      ),
      countOf(
        sql<{ n: number }>`
          select count(*)::int as n from consumer_leads
          where created_at >= now() - ${window}::interval and coalesce(is_simulated, false) = false
        `.catch(() =>
          sql<{ n: number }>`select count(*)::int as n from consumer_leads where created_at >= now() - ${window}::interval`,
        ),
      ),
      countOf(
        sql<{ n: number }>`
          select count(*)::int as n from appointments
          where created_at >= now() - ${window}::interval and coalesce(is_simulated, false) = false
        `.catch(() => sql<{ n: number }>`select count(*)::int as n from appointments where created_at >= now() - ${window}::interval`),
      ),
      countOf(sql<{ n: number }>`select count(*)::int as n from appointment_requests where created_at >= now() - ${window}::interval`),
      countOf(sql<{ n: number }>`select count(*)::int as n from outreach_queue where status = ${"sent"} and coalesce(sent_at, created_at) >= now() - ${window}::interval`),
      countOf(sql<{ n: number }>`select count(*)::int as n from outreach_queue where status = ${"failed"} and created_at >= now() - ${window}::interval`),
      countOf(
        sql<{ n: number }>`
          select count(*)::int as n from shop_social_inbox
          where created_at >= now() - ${window}::interval and status = ${"replied"}
        `,
      ),
      countOf(
        sql<{ n: number }>`
          select count(*)::int as n from outreach_telemetry_logs
          where provider = ${"twilio"} and created_at >= now() - ${window}::interval
            and lower(event_type) in ('delivered', 'sent')
        `,
      ),
      countOf(
        sql<{ n: number }>`
          select count(*)::int as n from lead_funnel_events
          where event = ${"dollar_unlocked"} and created_at >= now() - ${window}::interval
            and coalesce(is_simulated, false) = false
        `.catch(() =>
          sql<{ n: number }>`select count(*)::int as n from lead_funnel_events where event = ${"dollar_unlocked"} and created_at >= now() - ${window}::interval`,
        ),
      ),
      countOf(
        sql<{ n: number }>`
          select count(*)::int as n from lead_funnel_events
          where event = ${"mrr_active"} and created_at >= now() - ${window}::interval
            and coalesce(is_simulated, false) = false
        `.catch(() =>
          sql<{ n: number }>`select count(*)::int as n from lead_funnel_events where event = ${"mrr_active"} and created_at >= now() - ${window}::interval`,
        ),
      ),
      countOf(
        sql<{ n: number }>`
          select coalesce(sum(revenue_cents), 0)::int as n from lead_funnel_events
          where event in ('dollar_unlocked', 'mrr_active') and created_at >= now() - ${window}::interval
            and coalesce(is_simulated, false) = false
        `.catch(() =>
          sql<{ n: number }>`
            select coalesce(sum(revenue_cents), 0)::int as n from lead_funnel_events
            where event in ('dollar_unlocked', 'mrr_active') and created_at >= now() - ${window}::interval
          `,
        ),
      ),
      countOf(sql<{ n: number }>`select count(*)::int as n from axiom_dead_letters where created_at >= now() - ${window}::interval`),
      countOf(
        sql<{ n: number }>`
          select count(*)::int as n from watchdog_incidents
          where status in ('open', 'pending_owner', 'escalated')
        `,
      ),
      countOf(
        sql<{ n: number }>`
          select count(*)::int as n from shop_social_inbox
          where kind = ${"review"} and created_at >= now() - ${window}::interval
            and (star_rating between 1 and 2 or escalated_at is not null)
        `,
      ),
      sql<{ t: string | null }>`select max(sent_at)::text as t from outreach_queue`.catch(() => [{ t: null }]),
      sql<{ t: string | null }>`select max(created_at)::text as t from watchdog_incidents`.catch(() => [{ t: null }]),
    ]);

  const dollarUnlocks = unlocks;
  const mrrActive = mrr;
  return {
    hours: windowHours,
    shops: { active, trialing, paid },
    booked: { leads, appointments: appts, appointmentRequests: requests },
    outreach: { sent, failed, replies, smsDelivered: sms },
    stripe: {
      dollarUnlocks,
      mrrActive,
      revenueCents: revenue,
      conversionNote: `${dollarUnlocks} × $1 unlocks → ${mrrActive} × $150 MRR in the last ${windowHours}h (live rows only)`,
    },
    cron: {
      lastOutreachSentAt: lastSent[0]?.t ?? null,
      lastWatchdogAt: lastWatch[0]?.t ?? null,
      deadLetters: dead,
    },
    watchdogOpen: watchdog,
    negativeReviewHolds: holds,
  };
}

export type TenantHealth = {
  shop: {
    id: string;
    slug: string;
    name: string;
    niche: string;
    cityHint: string;
    billingStatus: string;
    connectStatus: string;
  } | null;
  social: Array<{ platform: string; status: string; tokenExpiresAt: string | null }>;
  recentLeads: Array<{ id: string; name: string; createdAt: string }>;
  recentAppointments: Array<{ id: string; status: string; createdAt: string }>;
  recentSms: Array<{ id: string; status: string; kind: string; createdAt: string }>;
  helperTurns: Array<{ id: string; service: string; createdAt: string }>;
  posts: Array<{ id: string; status: string; lastError: string; cause: string }>;
  incidents: Array<{ diagnosis: string; status: string; summary: string; tier: number }>;
};

export async function inspectTenantHealth(query: string): Promise<TenantHealth> {
  const q = String(query || "").trim().slice(0, 80);
  const empty: TenantHealth = {
    shop: null,
    social: [],
    recentLeads: [],
    recentAppointments: [],
    recentSms: [],
    helperTurns: [],
    posts: [],
    incidents: [],
  };
  if (!q) return empty;
  const sql = await getSql();
  const like = `%${q}%`;
  const shops = await sql<{
    id: string;
    slug: string;
    name: string;
    niche: string;
    address: string;
    billing_status: string | null;
    stripe_connect_status: string | null;
  }>`
    select s.id, s.slug, s.name, s.niche, s.address,
           b.status as billing_status, b.stripe_connect_status
    from shops s
    left join shop_billing b on b.shop_id = s.id
    where s.slug ilike ${like} or s.name ilike ${like} or s.address ilike ${like}
    order by (s.slug = ${q.toLowerCase()}) desc, s.created_at desc
    limit 1
  `.catch(() => []);
  const shop = shops[0];
  if (!shop) return empty;

  const [social, leads, appts, sms, helpers, posts, incidents] = await Promise.all([
    sql<{ platform: string; status: string; token_expires_at: string | Date | null }>`
      select platform, status, token_expires_at
      from shop_social_accounts where shop_id = ${shop.id}
    `.catch(() => []),
    sql<{ id: string; contact_name: string; created_at: string | Date }>`
      select id::text as id, contact_name, created_at
      from consumer_leads
      where shop_id = ${shop.id}
      order by created_at desc limit 8
    `.catch(() => []),
    sql<{ id: string; status: string; created_at: string | Date }>`
      select id, status, created_at from appointments
      where shop_id = ${shop.id}
      order by created_at desc limit 8
    `.catch(() => []),
    sql<{ id: string; status: string; kind: string; created_at: string | Date }>`
      select id, status, kind, created_at from shop_notifications
      where shop_id = ${shop.id} and channel = ${"sms"}
      order by created_at desc limit 8
    `.catch(() => []),
    sql<{ id: string; requested_service: string; created_at: string | Date }>`
      select id, requested_service, created_at from appointment_requests
      where shop_id = ${shop.id}
      order by created_at desc limit 8
    `.catch(() => []),
    sql<{ id: string; status: string; last_error: string }>`
      select id, status, last_error from shop_social_posts
      where shop_id = ${shop.id} and status in ('queued', 'failed', 'published')
      order by created_at desc limit 8
    `.catch(() => []),
    sql<{ diagnosis_code: string; status: string; summary: string; remediation_tier: number }>`
      select diagnosis_code, status, summary, remediation_tier
      from watchdog_incidents
      where shop_id = ${shop.id} and status in ('open', 'pending_owner', 'escalated')
      order by created_at desc limit 8
    `.catch(() => []),
  ]);

  return {
    shop: {
      id: shop.id,
      slug: shop.slug,
      name: shop.name,
      niche: shop.niche,
      cityHint: shop.address.slice(0, 80),
      billingStatus: shop.billing_status || "unknown",
      connectStatus: shop.stripe_connect_status || "none",
    },
    social: social.map((row) => ({
      platform: row.platform,
      status: row.status,
      tokenExpiresAt: row.token_expires_at ? String(row.token_expires_at) : null,
    })),
    recentLeads: leads.map((row) => ({
      id: row.id,
      name: row.contact_name,
      createdAt: String(row.created_at),
    })),
    recentAppointments: appts.map((row) => ({
      id: row.id,
      status: row.status,
      createdAt: String(row.created_at),
    })),
    recentSms: sms.map((row) => ({
      id: row.id,
      status: row.status,
      kind: row.kind,
      createdAt: String(row.created_at),
    })),
    helperTurns: helpers.map((row) => ({
      id: row.id,
      service: row.requested_service,
      createdAt: String(row.created_at),
    })),
    posts: posts.map((row) => ({
      id: row.id,
      status: row.status,
      lastError: row.last_error ? "[see cause]" : "",
      cause: row.status === "failed" || row.last_error ? rootCauseForFailedPost(row.last_error) : "",
    })),
    incidents: incidents.map((row) => ({
      diagnosis: row.diagnosis_code,
      status: row.status,
      summary: row.summary,
      tier: row.remediation_tier,
    })),
  };
}

export type SystemErrorReport = {
  subsystem: string;
  failedPosts: Array<{ id: string; shopId: string; cause: string }>;
  twilio: Array<{ errorCode: string; count: number; cause: string }>;
  webhooks: Array<{ source: string; reason: string; createdAt: string }>;
  heldReviews: Array<{ shopId: string; stars: number | null; excerpt: string }>;
};

export async function diagnoseSystemErrors(subsystem = "all", limit = 12): Promise<SystemErrorReport> {
  const cap = clampErrorLimit(limit);
  const focus = String(subsystem || "all").toLowerCase();
  const sql = await getSql();
  const wantSocial = focus === "all" || focus === "social" || focus === "social_oauth";
  const wantTwilio = focus === "all" || focus === "twilio";
  const wantHooks = focus === "all" || focus === "webhooks" || focus === "platform";
  const wantReviews = focus === "all" || focus === "reviews" || focus === "social";

  const failedPosts = wantSocial
    ? await sql<{ id: string; shop_id: string; last_error: string }>`
        select id, shop_id, last_error from shop_social_posts
        where status = ${"failed"}
        order by created_at desc limit ${cap}
      `.catch(() => [])
    : [];

  const twilioRows = wantTwilio
    ? await sql<{ error_code: string; n: number }>`
        select error_code, count(*)::int as n
        from outreach_telemetry_logs
        where provider = ${"twilio"}
          and error_code in ('30007', '30034')
          and created_at > now() - interval '7 days'
        group by error_code
      `.catch(() => [])
    : [];

  const webhooks = wantHooks
    ? await sql<{ source: string; reason: string; created_at: string | Date }>`
        select source, reason, created_at from axiom_dead_letters
        order by created_at desc limit ${cap}
      `.catch(() => [])
    : [];

  const heldReviews = wantReviews
    ? await sql<{ shop_id: string; star_rating: number | null; body: string }>`
        select shop_id, star_rating, body from shop_social_inbox
        where kind = ${"review"}
          and (star_rating between 1 and 2 or escalated_at is not null)
        order by created_at desc limit ${cap}
      `.catch(() => [])
    : [];

  return {
    subsystem: focus,
    failedPosts: failedPosts.map((row) => ({
      id: row.id,
      shopId: row.shop_id,
      cause: rootCauseForFailedPost(row.last_error),
    })),
    twilio: twilioRows.map((row) => ({
      errorCode: row.error_code,
      count: row.n,
      cause: rootCauseForTwilio(row.error_code),
    })),
    webhooks: webhooks.map((row) => ({
      source: row.source,
      reason: row.reason.slice(0, 180),
      createdAt: String(row.created_at),
    })),
    heldReviews: heldReviews.map((row) => ({
      shopId: row.shop_id,
      stars: row.star_rating,
      excerpt: String(row.body || "").slice(0, 120),
    })),
  };
}

export type CopilotTurn = {
  question: string;
  briefing: string;
  facts: unknown;
  proposedAction: ProposedCopilotAction | null;
  actionResult?: unknown;
  usedLlm: boolean;
};

async function gatherFacts(question: string): Promise<{ title: string; facts: unknown }> {
  const intent = parseCopilotIntent(question);
  if (intent.kind === "tenant") {
    return { title: `Tenant health · ${intent.query}`, facts: await inspectTenantHealth(intent.query) };
  }
  if (intent.kind === "errors") {
    return { title: "Watchdog & errors", facts: await diagnoseSystemErrors(intent.subsystem, intent.limit) };
  }
  const briefing = await getExecutiveBriefing(intent.hours);
  if (intent.focus === "conversions") {
    return { title: "$1 → $150 conversions", facts: { hours: briefing.hours, stripe: briefing.stripe, shops: briefing.shops } };
  }
  if (intent.focus === "outreach") {
    return {
      title: "Outreach & lead pulse",
      facts: { hours: briefing.hours, outreach: briefing.outreach, booked: briefing.booked, cron: briefing.cron },
    };
  }
  return { title: "Morning briefing", facts: briefing };
}

function diagnosticTools(): {
  getExecutiveBriefing: Tool;
  inspectTenantHealth: Tool;
  diagnoseSystemErrors: Tool;
} {
  return {
    getExecutiveBriefing: {
      description: "Live shop, booking, outreach, Stripe $1→$150, cron, watchdog, and review-hold counts.",
      inputSchema: jsonSchema({
        type: "object",
        properties: { hours: { type: "number" } },
        additionalProperties: false,
      }),
      execute: async (input: { hours?: number }) => redactSecrets(await getExecutiveBriefing(input.hours)),
    } as Tool,
    inspectTenantHealth: {
      description: "Look up one tenant by slug, name, or city. Returns billing, social status, leads, SMS, posts, incidents. Never tokens.",
      inputSchema: jsonSchema({
        type: "object",
        properties: { query: { type: "string" } },
        required: ["query"],
        additionalProperties: false,
      }),
      execute: async (input: { query: string }) => redactSecrets(await inspectTenantHealth(input.query)),
    } as Tool,
    diagnoseSystemErrors: {
      description: "Recent failed social posts, Twilio 30007/30034, webhook dead letters, held 1–2 star reviews.",
      inputSchema: jsonSchema({
        type: "object",
        properties: {
          subsystem: { type: "string" },
          limit: { type: "number" },
        },
        additionalProperties: false,
      }),
      execute: async (input: { subsystem?: string; limit?: number }) =>
        redactSecrets(await diagnoseSystemErrors(input.subsystem, input.limit)),
    } as Tool,
  };
}

async function summarizeWithGrok(question: string, title: string, facts: unknown): Promise<string | null> {
  const apiKey = process.env.XAI_API_KEY?.trim() ?? "";
  if (!apiKey) return null;
  const xai = createOpenAI({
    apiKey,
    baseURL: "https://api.x.ai/v1",
    name: "xai",
  });
  const grounded = JSON.stringify(redactSecrets(facts));
  const result = await generateText({
    model: xai.chat("grok-4.5"),
    system: `You are the Axiom master-desk copilot. Answer only with numbers present in tool results or the GROUND_TRUTH JSON. Never invent counts, revenue, or tenant names. Never print secrets, tokens, or API keys. Cyber-obsidian HUD tone: concise, operational. If a number is missing, say "not in tables".`,
    prompt: `Question: ${question}\nGROUND_TRUTH (${title}): ${grounded.slice(0, 12_000)}`,
    tools: diagnosticTools(),
    stopWhen: stepCountIs(4),
    maxOutputTokens: 700,
  });
  const text = result.text.trim();
  return text || null;
}

export async function executeConfirmedCopilotAction(input: {
  id: CopilotActionId;
  payload?: Record<string, string>;
  origin?: string;
}): Promise<unknown> {
  if (input.id === "run_watchdog_sweep") {
    const { runWatchdogSweep } = await import("./master-watchdog.server");
    return runWatchdogSweep(input.origin);
  }
  const shopId = String(input.payload?.shopId || "").trim();
  const postId = String(input.payload?.postId || "").trim();
  if (!shopId || !postId) throw Object.assign(new Error("shopId and postId required"), { status: 400 });
  const sql = await getSql();
  const posts = await sql<{
    id: string;
    shop_id: string;
    caption: string;
    channels: unknown;
    asset_id: string | null;
    delivered: unknown;
  }>`
    select id, shop_id, caption, channels, asset_id, delivered
    from shop_social_posts where id = ${postId} and shop_id = ${shopId} limit 1
  `.catch(() => []);
  const post = posts[0];
  if (!post) throw Object.assign(new Error("Post not found"), { status: 404 });
  const { publishSocialPostForShop } = await import("./social-publish.server");
  return publishSocialPostForShop({
    shopId: post.shop_id,
    postId: post.id,
    caption: post.caption,
    channels: post.channels,
    assetId: post.asset_id,
    existing: post.delivered,
    origin: input.origin,
  });
}

export async function handleMasterCopilot(request: Request): Promise<CopilotTurn> {
  const { assertAutopilotDesk } = await import("./autopilot.server");
  await assertAutopilotDesk(request);
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const origin = new URL(request.url).origin;

  const confirm = body.confirmAction && typeof body.confirmAction === "object" ? (body.confirmAction as Record<string, unknown>) : null;
  if (body.confirmed === true && confirm && typeof confirm.id === "string" && isCopilotActionId(confirm.id)) {
    const payload =
      confirm.payload && typeof confirm.payload === "object" ? (confirm.payload as Record<string, string>) : {};
    const actionResult = redactSecrets(
      await executeConfirmedCopilotAction({ id: confirm.id, payload, origin }),
    );
    return {
      question: String(body.question || confirm.id),
      briefing: `Confirmed action \`${confirm.id}\` executed.`,
      facts: actionResult,
      proposedAction: null,
      actionResult,
      usedLlm: false,
    };
  }

  const question = String(body.question || "").trim().slice(0, 500);
  if (!question) {
    throw Object.assign(new Error("Ask a question"), { status: 400 });
  }
  const gathered = await gatherFacts(question);
  const facts = redactSecrets(gathered.facts);
  const llm = await summarizeWithGrok(question, gathered.title, facts).catch(() => null);
  const briefing = llm || formatFactsBriefing(gathered.title, facts);
  const extra =
    gathered.facts && typeof gathered.facts === "object"
      ? (gathered.facts as Record<string, unknown>)
      : undefined;
  return {
    question,
    briefing,
    facts,
    proposedAction: proposeCopilotAction(question, extra),
    usedLlm: Boolean(llm),
  };
}
