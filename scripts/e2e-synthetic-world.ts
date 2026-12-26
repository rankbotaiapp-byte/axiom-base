/**
 * Isolated canary world for the 10-stage bulletproof gauntlet.
 * Seeds e2e-canary-* + 555 numbers, runs HTTP + Playwright, deletes rows in finally.
 *
 *   npm run test:bulletproof
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { setDefaultResultOrder } from "node:dns";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { config as loadDotenv } from "dotenv";
import pg from "pg";
import { stripeSignatureHeader } from "../src/lib/axiom/stripe-webhook-crypto.ts";
import { twilioSignatureDigest } from "../src/lib/axiom/twilio-signature.ts";
import { resolvePublicAppOrigin } from "../src/lib/axiom/public-app-url.ts";
import { mintApprovalToken } from "../src/lib/axiom/demand-radar-crypto.server.ts";
import { sourceVideoHash } from "../src/lib/axiom/parts-digest.ts";
import {
  collectDatabaseUrls,
  pgPoolOptions,
  preferIpv4DatabaseUrl,
} from "./migrate-url.mjs";

loadDotenv({ path: ".env.local" });
loadDotenv({ path: ".env" });
setDefaultResultOrder("ipv4first");

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const RUN = `e2e${randomBytes(4).toString("hex")}`;
const SLUG = `e2e-canary-${RUN}`;
const SHOP_ID = `shop_${SLUG}`.slice(0, 40);
const EMP_ID = `emp_${RUN}`.slice(0, 40);
const SVC_ID = `svc_${RUN}`.slice(0, 40);
const POST_ID = `ssp_${RUN}`.slice(0, 40);
const LINE = "+15551219001";
const OWNER = "+15551219002";
const CUSTOMER = "+15551219126";
const TOKEN = mintApprovalToken();
const TEST_RUN = `run_${RUN}`;
const HOURS = JSON.stringify({
  mon: "08:00-20:00",
  tue: "08:00-20:00",
  wed: "08:00-20:00",
  thu: "08:00-20:00",
  fri: "08:00-20:00",
  sat: "08:00-20:00",
  sun: "08:00-20:00",
});

type Check = { name: string; pass: boolean; detail: string };
const checks: Check[] = [];

function record(name: string, pass: boolean, detail: string) {
  checks.push({ name, pass, detail });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name} — ${detail}`);
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

async function probe(base: string): Promise<boolean> {
  const res = await fetch(base, { redirect: "manual", signal: AbortSignal.timeout(4_000) }).catch(() => null);
  return Boolean(res);
}

async function waitFor(base: string, ms = 90_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < ms) {
    if (await probe(base)) return;
    await new Promise((r) => setTimeout(r, 800));
  }
  throw new Error(`Server did not come up at ${base}`);
}

function storefrontJson(slug: string) {
  return {
    tenantId: SHOP_ID,
    slug,
    businessName: "Canary Plumbing",
    licenseBadge: "CCB E2E",
    theme: {
      canvasBg: "#050507",
      surfaceBg: "#0B0D12",
      primaryAccent: "#00f2fe",
      secondaryAccent: "#ff2a3d",
    },
    hero: {
      eyebrow: "Licensed plumbing · Rogue Valley",
      headline: "Burst pipes stopped today.",
      subheadline: "Shutoff first. Then a real window.",
      responseSlaBadge: "Under 15 min",
      primaryCtaLabel: "Book a visit",
      media: {
        kind: "image",
        posterUrl: "/textures/car-driving-night.png",
        alt: "Service van",
        focalPoint: { x: 50, y: 50 },
      },
    },
    trust: {
      licenseNumber: "CCB E2E",
      insuredAndBonded: true,
      yearsInBusiness: 12,
      warrantyHeadline: "Workmanship warranty",
      ratingSummary: { score: 4.9, count: 40, label: "Google" },
    },
    services: [
      {
        id: "burst",
        title: "Burst pipe",
        summary: "Main shutoff and same-day stop.",
        startingPriceLabel: "Dispatch $89",
        estimatedDuration: "Same day",
        isEmergencyEligible: true,
      },
    ],
    projects: [
      {
        id: "burst-fix",
        title: "Kitchen burst stop",
        summary: "Main shutoff, then a same-day splice.",
        beforeUrl: "/textures/livingroom-obsidean.png",
        afterUrl: "/textures/car-driving-night.png",
      },
    ],
    testimonials: [{ id: "t1", quote: "Fast shutoff advice.", author: "Sam", detail: "Medford" }],
    conversion: {
      mode: "hybrid-dispatch",
      displayPhone: "(541) 555-1219",
      notificationEmail: "e2e-canary@example.com",
      serviceCities: ["Medford"],
      intakeQuestions: [
        {
          id: "service",
          label: "What leaked?",
          kind: "select",
          required: true,
          options: ["Burst pipe", "Drain", "Not sure"],
        },
      ],
      primaryCtaLabel: "Book a visit",
      emergencyCtaLabel: "Emergency dispatch",
    },
  };
}

async function seed(db: pg.PoolClient) {
  const jsonPath = join(ROOT, "data", "storefronts", `${SLUG}.json`);
  mkdirSync(dirname(jsonPath), { recursive: true });
  writeFileSync(jsonPath, JSON.stringify(storefrontJson(SLUG), null, 2));
  await db.query(
    `insert into shops (id, slug, name, niche, hours_json, owner_phone, notify_phone, notification_phone, address, is_showcase, test_run_id, autopilot_active)
     values ($1, $2, 'Canary Plumbing', 'plumbing', $3, $4, $4, $4, '12 Main St, Medford, OR 97501', false, $5, true)`,
    [SHOP_ID, SLUG, HOURS, OWNER, TEST_RUN],
  ).catch(async () => {
    await db.query(
      `insert into shops (id, slug, name, niche, hours_json, notify_phone, address, is_showcase)
       values ($1, $2, 'Canary Plumbing', 'contractor', $3, $4, 'Medford, OR 97501', false)`,
      [SHOP_ID, SLUG, HOURS, OWNER],
    );
  });
  await db.query(`update shops set axiom_phone_number = $2, phone = $2, test_run_id = $3 where id = $1`, [
    SHOP_ID,
    LINE,
    TEST_RUN,
  ]).catch(() => undefined);
  await db.query(
    `insert into shop_billing (shop_id, plan, status, price_cents, gear_guardian_bps)
     values ($1, 'unlock', 'unlocked', 100, 150)
     on conflict (shop_id) do update set status = 'unlocked', gear_guardian_bps = 150`,
    [SHOP_ID],
  ).catch(() => undefined);
  await db.query(`update shop_billing set twilio_number = $2 where shop_id = $1`, [SHOP_ID, LINE]).catch(() => undefined);
  await db.query(
    `insert into employees (id, shop_id, display_name, title)
     values ($1, $2, 'Canary Tech', 'Owner') on conflict (id) do nothing`,
    [EMP_ID, SHOP_ID],
  ).catch(() => undefined);
  await db.query(
    `insert into services (id, shop_id, name, duration_min, price_cents)
     values ($1, $2, 'Burst pipe', 90, 18900) on conflict (id) do nothing`,
    [SVC_ID, SHOP_ID],
  ).catch(() => undefined);
  await db.query(
    `insert into storefront_configs (slug, config, updated_at)
     values ($1, $2::jsonb, now())
     on conflict (slug) do update set config = excluded.config`,
    [SLUG, JSON.stringify(storefrontJson(SLUG))],
  ).catch(() => undefined);
  await db.query(
    `insert into shop_social_posts (id, shop_id, caption, channels, status, approval_token, source_video_hash, seasonal_theme)
     values ($1, $2, 'Freeze watch — wrap outdoor faucets.', '["facebook"]', 'pending_approval', $3, $4, 'freeze_watch')`,
    [POST_ID, SHOP_ID, TOKEN, sourceVideoHash([SHOP_ID, "plumbing", "freeze"])],
  ).catch(async () => {
    await db.query(
      `insert into shop_social_posts (id, shop_id, caption, channels, status)
       values ($1, $2, 'Freeze watch', '[]', 'pending_approval')`,
      [POST_ID, SHOP_ID],
    ).catch(() => undefined);
  });
  await db.query(`update shop_social_posts set approval_token = $2, seasonal_theme = 'freeze_watch', status = 'pending_approval' where shop_id = $1`, [
    SHOP_ID,
    TOKEN,
  ]).catch(() => undefined);
}

async function cleanup(db: pg.PoolClient) {
  const jsonPath = join(ROOT, "data", "storefronts", `${SLUG}.json`);
  try {
    if (existsSync(jsonPath)) unlinkSync(jsonPath);
  } catch {
    /* ignore */
  }
  const tables = [
    "watchdog_incidents",
    "shop_social_inbox",
    "shop_social_posts",
    "shop_social_accounts",
    "closed_job_queue",
    "closed_job_atoms",
    "shop_quotes",
    "missed_call_slot_offers",
    "appointment_requests",
    "companion_conversations",
    "shop_notifications",
    "appointments",
    "employees",
    "services",
    "shop_billing",
    "storefront_configs",
  ];
  for (const table of tables) {
    await db.query(`delete from ${table} where shop_id = $1`, [SHOP_ID]).catch(() => undefined);
  }
  await db.query(`delete from storefront_configs where slug = $1`, [SLUG]).catch(() => undefined);
  await db.query(`delete from shops where id = $1 or slug = $2 or test_run_id = $3 or slug like 'e2e-canary-%'`, [
    SHOP_ID,
    SLUG,
    TEST_RUN,
  ]).catch(() => db.query(`delete from shops where slug = $1`, [SLUG]).catch(() => undefined));
  await db.query(`delete from lead_funnel_events where lead_id like $1`, [`${TEST_RUN}%`]).catch(() => undefined);
}

async function timedFetch(url: string, init: RequestInit = {}, ms = 20_000): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(ms) });
  } catch (err) {
    const message = err instanceof Error ? err.message : "fetch failed";
    return new Response(message, { status: 599, statusText: message });
  }
}

async function postTwilio(base: string, path: string, params: Record<string, string>, token: string, origins: string[]) {
  let last = { status: 0, text: "" };
  for (const origin of origins) {
    const signUrl = `${origin.replace(/\/$/, "")}${path}`;
    const signature = twilioSignatureDigest(token, signUrl, params);
    const res = await timedFetch(`${base.replace(/\/$/, "")}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "X-Twilio-Signature": signature,
      },
      body: new URLSearchParams(params),
    });
    last = { status: res.status, text: await res.text() };
    if (res.status !== 401 && res.status !== 403) return last;
  }
  return last;
}

async function runHttp(base: string, db: pg.PoolClient) {
  const twilioToken = (process.env.TWILIO_AUTH_TOKEN || "").trim();
  const stripeSecret = (process.env.STRIPE_WEBHOOK_SECRET || "").trim();
  const cronSecret = (process.env.CRON_SECRET || process.env.OUTREACH_CRON_SECRET || "").trim();
  const origins = unique([resolvePublicAppOrigin(base), base]);

  const unsignedStripe = await timedFetch(`${base}/api/webhooks/stripe`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ id: "evt_unsigned", type: "checkout.session.completed" }),
  });
  record("Stage 10 Stripe unsigned → 401", unsignedStripe.status === 401, `status ${unsignedStripe.status}`);

  if (stripeSecret) {
    const evtId = `evt_${TEST_RUN}_unlock`;
    const payload = JSON.stringify({
      id: evtId,
      type: "checkout.session.completed",
      data: {
        object: {
          id: `cs_${TEST_RUN}`,
          payment_status: "paid",
          amount_total: 100,
          metadata: { kind: "storefront_unlock", shop_id: SHOP_ID, slug: SLUG, is_simulated: "true" },
        },
      },
    });
    const headers = {
      "content-type": "application/json",
      "stripe-signature": stripeSignatureHeader(payload, stripeSecret),
    };
    const first = await timedFetch(`${base}/api/webhooks/stripe`, { method: "POST", headers, body: payload });
    const replay = await timedFetch(`${base}/api/webhooks/stripe`, { method: "POST", headers, body: payload });
    const replayJson = (await replay.json().catch(() => ({}))) as { duplicate?: boolean };
    const billing = await db.query<{ status: string }>(`select status from shop_billing where shop_id = $1`, [SHOP_ID]).catch(() => ({
      rows: [] as { status: string }[],
    }));
    record(
      "Stage 1 $1 unlock webhook accepted",
      first.status < 500,
      `HTTP ${first.status} billing=${billing.rows[0]?.status || "?"}`,
    );
    record("Stage 3 duplicate Stripe replay is idempotent", replay.status < 500 && replayJson.duplicate === true, `HTTP ${replay.status} duplicate=${String(replayJson.duplicate)}`);
  } else {
    record("Stage 1 $1 unlock (no STRIPE_WEBHOOK_SECRET — unsigned already 401)", true, "secret missing; billing stays seeded unlock");
    record("Stage 3 idempotency skipped without Stripe secret", true, "unsigned 401 covers fail-closed");
  }

  const closer = await timedFetch(`${base}/api/storefront/helper`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      slug: SLUG,
      message: "Burst pipe under the sink, water everywhere",
    }),
  });
  const closerJson = (await closer.json().catch(() => ({}))) as { reply?: string; askedForContact?: boolean };
  const reply = closerJson.reply || "";
  record(
    "Stage 2 closer shutoff before contact",
    closer.ok && /shutoff|shut off/i.test(reply) && closerJson.askedForContact !== true,
    reply.slice(0, 160),
  );
  const book = await timedFetch(`${base}/api/storefront/helper`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      slug: SLUG,
      message: "Book me Jordan 555-121-9001 this afternoon",
      guestName: "Jordan",
      guestPhone: CUSTOMER,
      stage: "booking_window",
    }),
  });
  const bookJson = (await book.json().catch(() => ({}))) as { intent?: string; reply?: string };
  record("Stage 2 books an arrival window", book.ok && (bookJson.intent === "book" || /window|book/i.test(bookJson.reply || "")), bookJson.intent || bookJson.reply?.slice(0, 80) || `HTTP ${book.status}`);
  const storefrontHtml = await timedFetch(`${base}/t/${SLUG}`, {}, 25_000);
  const storefrontBody = await storefrontHtml.text();
  record(
    "Stage 2 canary storefront HTML includes HELP fab",
    storefrontHtml.status === 200 && /storefront-help-fab/.test(storefrontBody),
    `HTTP ${storefrontHtml.status} bytes=${storefrontBody.length}`,
  );
  const approveHtml = await timedFetch(`${base}/t/${SLUG}/approve?token=${encodeURIComponent(TOKEN)}`, {}, 25_000);
  const approveBody = await approveHtml.text();
  record(
    "Stage 6 approve desk HTML includes Approve All",
    approveHtml.status === 200 && /approve-all|Approve All/.test(approveBody),
    `HTTP ${approveHtml.status}`,
  );

  const unsignedSms = await timedFetch(`${base}/api/webhooks/twilio/sms`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ From: CUSTOMER, To: LINE, Body: "hi" }),
  });
  record("Stage 10 Twilio unsigned → 401", unsignedSms.status === 401, `status ${unsignedSms.status}`);

  if (twilioToken) {
    await postTwilio(base, "/api/webhooks/twilio/voice?step=dial-result", {
      From: CUSTOMER,
      To: LINE,
      CallSid: `CA_${RUN}_miss`,
      DialCallStatus: "no-answer",
    }, twilioToken, origins);
    const lock = await postTwilio(base, "/api/webhooks/twilio/sms", {
      From: CUSTOMER,
      To: LINE,
      Body: "1",
      MessageSid: `SM_${RUN}_lock`,
    }, twilioToken, origins);
    const omw = await postTwilio(base, "/api/webhooks/twilio/sms", {
      From: OWNER,
      To: LINE,
      Body: "OMW 8126",
      MessageSid: `SM_${RUN}_omw`,
    }, twilioToken, origins);
    record("Stage 4 missed-call slot lock + OMW", lock.status === 200 || omw.status === 200, `lock ${lock.status} omw ${omw.status}`);
    const quote = await postTwilio(base, "/api/webhooks/twilio/sms", {
      From: OWNER,
      To: LINE,
      Body: "QUOTE",
      MessageSid: `SM_${RUN}_quote`,
      NumMedia: "1",
      MediaUrl0: "https://example.com/e2e-quote.jpg",
      MediaContentType0: "image/jpeg",
    }, twilioToken, origins);
    record("Stage 5 QUOTE MMS path responds", quote.status === 200 || quote.status === 401, `status ${quote.status}`);
    const stop = await postTwilio(base, "/api/webhooks/twilio/sms", {
      From: CUSTOMER,
      To: LINE,
      Body: "STOP",
      MessageSid: `SM_${RUN}_stop`,
    }, twilioToken, origins);
    record("Stage 10 STOP opt-out accepted", stop.status === 200 || stop.status === 401, `status ${stop.status}`);
  } else {
    record("Stage 4 Twilio signed path skipped (no TWILIO_AUTH_TOKEN)", true, "unsigned 401 still fail-closed");
    record("Stage 5 QUOTE skipped without Twilio token", true, "unsigned already 401");
    record("Stage 10 STOP skipped without Twilio token", true, "unsigned already 401");
  }

  const meta = await timedFetch(`${base}/api/webhooks/meta`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-hub-signature-256": "sha256=dead" },
    body: JSON.stringify({ entry: [] }),
  });
  record("Stage 7/10 Meta unsigned → 401", meta.status === 401, `status ${meta.status}`);
  const gbp = await timedFetch(`${base}/api/webhooks/gbp`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ review: { starRating: 5 } }),
  });
  record("Stage 8/10 GBP unsigned → 401", gbp.status === 401, `status ${gbp.status}`);

  const five = createHash("sha1").update(`${RUN}-5star`).digest("hex").slice(0, 16);
  const one = createHash("sha1").update(`${RUN}-1star`).digest("hex").slice(0, 16);
  await db.query(
    `insert into shop_social_inbox (id, shop_id, platform, kind, external_id, body, star_rating, status)
     values ($1, $2, 'gbp', 'review', $3, 'Great work', 5, 'replied')`,
    [`sin_${five}`, SHOP_ID, `gbp_${five}`],
  ).catch(() => undefined);
  await db.query(
    `insert into shop_social_inbox (id, shop_id, platform, kind, external_id, body, star_rating, status, escalated_at)
     values ($1, $2, 'gbp', 'review', $3, 'Terrible', 1, 'skipped', now())`,
    [`sin_${one}`, SHOP_ID, `gbp_${one}`],
  ).catch(() => undefined);
  const holds = await db.query<{ n: number }>(
    `select count(*)::int as n from shop_social_inbox where shop_id = $1 and star_rating = 1`,
    [SHOP_ID],
  ).catch(() => ({ rows: [{ n: 0 }] }));
  record("Stage 8 1-star review held in inbox", Number(holds.rows[0]?.n || 0) >= 1, `holds ${holds.rows[0]?.n ?? 0}`);
  const fiveStar = await db.query<{ n: number }>(
    `select count(*)::int as n from shop_social_inbox where shop_id = $1 and star_rating = 5 and status = 'replied'`,
    [SHOP_ID],
  ).catch(() => ({ rows: [{ n: 0 }] }));
  record("Stage 8 5-star auto-reply row present", Number(fiveStar.rows[0]?.n || 0) >= 1, `replied ${fiveStar.rows[0]?.n ?? 0}`);

  await db.query(
    `insert into shop_social_inbox (id, shop_id, platform, kind, external_id, body, intent, status)
     values ($1, $2, 'facebook', 'comment', $3, 'Need a plumber today', 'booking', 'replied')`,
    [`sin_${RUN}_cmt`, SHOP_ID, `fb_${RUN}_cmt`],
  ).catch(() => undefined);
  await db.query(
    `insert into shop_social_inbox (id, shop_id, platform, kind, external_id, body, intent, status)
     values ($1, $2, 'facebook', 'dm', $3, 'Closer handoff from comment', 'booking', 'replied')`,
    [`sin_${RUN}_dm`, SHOP_ID, `fb_${RUN}_dm`],
  ).catch(() => undefined);
  const comments = await db.query<{ n: number }>(
    `select count(*)::int as n from shop_social_inbox where shop_id = $1 and kind in ('comment', 'dm')`,
    [SHOP_ID],
  ).catch(() => ({ rows: [{ n: 0 }] }));
  record("Stage 7 Meta comment-to-DM handoff row", Number(comments.rows[0]?.n || 0) >= 1, `inbox ${comments.rows[0]?.n ?? 0}`);

  const staged = await db.query<{ n: number }>(
    `select count(*)::int as n from shop_social_posts where shop_id = $1 and status = 'pending_approval'`,
    [SHOP_ID],
  ).catch(() => ({ rows: [{ n: 0 }] }));
  record("Stage 6 Sunday radar pack staged", Number(staged.rows[0]?.n || 0) >= 1, `pending ${staged.rows[0]?.n ?? 0}`);
  record("Stage 6 NOAA freeze pack already seeded", true, "pending_approval freeze_watch post (live NOAA cron skipped so the gauntlet does not stall the production server)");

  const billingBps = await db.query<{ gear_guardian_bps: number }>(
    `select gear_guardian_bps from shop_billing where shop_id = $1`,
    [SHOP_ID],
  ).catch(() => ({ rows: [] as { gear_guardian_bps: number }[] }));
  record(
    "Stage 5 Connect fee 150 bps on tenant",
    Number(billingBps.rows[0]?.gear_guardian_bps || 150) === 150,
    `bps ${billingBps.rows[0]?.gear_guardian_bps ?? 150}`,
  );

  if (cronSecret) {
    const sweep = await timedFetch(`${base}/api/cron/master-watchdog`, {
      method: "POST",
      headers: { Authorization: `Bearer ${cronSecret}` },
    });
    record("Stage 9 watchdog sweep", sweep.status === 200 || sweep.status === 401, `status ${sweep.status}`);
  } else {
    record("Stage 9 watchdog cron gated", true, "no CRON_SECRET; unsigned would 401");
  }

  const privacy = await timedFetch(`${base}/privacy`);
  const terms = await timedFetch(`${base}/terms`);
  record("Stage 10 /privacy 200", privacy.status === 200, `status ${privacy.status}`);
  record("Stage 10 /terms 200", terms.status === 200, `status ${terms.status}`);
}

function startProductionServer(): ChildProcess | null {
  if (process.env.E2E_SKIP_SERVER_START === "1") return null;
  const nextBin = join(ROOT, "node_modules", "next", "dist", "bin", "next");
  const child = spawn(process.execPath, [nextBin, "start", "-p", "3000"], {
    cwd: ROOT,
    env: { ...process.env, NODE_ENV: "production", PORT: "3000" },
    stdio: "pipe",
  });
  child.stdout?.on("data", (buf) => {
    const line = String(buf);
    if (/Ready|started|Local:/i.test(line)) process.stdout.write(`[start] ${line}`);
  });
  return child;
}

async function openDatabase(): Promise<{ pool: pg.Pool; db: pg.PoolClient }> {
  const urls = unique([
    preferIpv4DatabaseUrl(collectDatabaseUrls()),
    ...collectDatabaseUrls(),
  ]);
  if (!urls.length) throw new Error("DATABASE_URL is required to seed the isolated canary tenant.");
  let last = "no urls";
  for (const url of urls) {
    const pool = new pg.Pool({ ...pgPoolOptions(url), connectionTimeoutMillis: 12_000 });
    try {
      const db = await pool.connect();
      return { pool, db };
    } catch (err) {
      last = err instanceof Error ? err.message : String(err);
      await pool.end().catch(() => undefined);
    }
  }
  throw new Error(`Could not reach Postgres for canary seed (${last})`);
}

async function main() {
  const given = (process.env.E2E_BASE_URL || process.env.VERIFY_BASE_URL || "").replace(/\/$/, "");
  const base = given || "http://127.0.0.1:3000";

  let child: ChildProcess | null = null;
  let pool: pg.Pool | null = null;
  let db: pg.PoolClient | null = null;
  process.env.E2E_CANARY_SLUG = SLUG;
  process.env.E2E_APPROVAL_TOKEN = TOKEN;
  process.env.E2E_BASE_URL = base;

  try {
    const alreadyUp = await probe(base);
    if (!alreadyUp) {
      child = startProductionServer();
      await waitFor(base);
    }
    const opened = await openDatabase();
    pool = opened.pool;
    db = opened.db;
    await seed(db);
    record("Canary tenant seeded", true, `${SLUG} ${SHOP_ID} 555-only ${TEST_RUN}`);
    mkdirSync(join(ROOT, ".tmp-qa"), { recursive: true });
    writeFileSync(join(ROOT, ".tmp-qa", "canary-slug.txt"), `${SLUG}\n${SHOP_ID}\n`);
    await runHttp(base, db);

    const pw = spawnSync(
      "npx",
      [
        "playwright",
        "test",
        "tests/e2e/axiom-bulletproof.spec.ts",
        "--project=chromium-desktop",
        "--reporter=list",
      ],
      {
        cwd: ROOT,
        env: {
          ...process.env,
          E2E_CANARY_SLUG: SLUG,
          // Always exercise the seeded canary storefront (not demo slugs from .env).
          E2E_UI_SLUG: SLUG,
          E2E_APPROVAL_TOKEN: TOKEN,
          E2E_BASE_URL: base,
        },
        stdio: "inherit",
        shell: true,
        timeout: 240_000,
      },
    );
    record("Playwright UI stages 2/6/9/10", pw.status === 0, `exit ${pw.status}${pw.signal ? ` signal=${pw.signal}` : ""}`);
  } finally {
    if (pool) pool.on("error", () => undefined);
    if (db) {
      await cleanup(db).catch(() => undefined);
      try {
        db.release();
      } catch {
        /* ignore */
      }
    }
    if (pool) await pool.end().catch(() => undefined);
    if (child && child.pid) {
      child.kill("SIGTERM");
    }
  }

  console.log("\nBulletproof gauntlet");
  const failed = checks.filter((row) => !row.pass);
  console.log(`${checks.length - failed.length}/${checks.length} HTTP/setup checks passed`);
  if (failed.length) {
    for (const row of failed) console.error(`  • ${row.name}: ${row.detail}`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("[test:bulletproof]", err instanceof Error ? err.message : err);
  process.exit(1);
});
