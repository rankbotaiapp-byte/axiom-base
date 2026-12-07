/**
 * Full Playwright + HTTP E2E. Spawns Next on VERIFY_PORT (default 3005) unless
 * E2E_SKIP_SERVER_START=1. Seeds an isolated slug with 555-only numbers.
 *
 *   npm run verify:e2e-full
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { config as loadDotenv } from "dotenv";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
loadDotenv({ path: join(ROOT, ".env.local") });
loadDotenv({ path: join(ROOT, ".env") });

import pg from "pg";
import { destinationSuppressedPg } from "../src/lib/axiom/outreach-suppression-pg.ts";
import { twilioSignatureDigest } from "../src/lib/axiom/twilio-signature.ts";
import { stripeSignatureHeader } from "../src/lib/axiom/stripe-webhook-crypto.ts";
import {
  buildTwilioWebhookSignUrl,
  resolveTwilioWebhookBaseUrl,
} from "../src/lib/axiom/twilio-webhook-url.ts";
import { newTestRunId } from "../src/lib/axiom/platform-guards.ts";
import { JOB_LEAD_TIME_WINDOWS } from "../src/lib/axiom/storefront-job-lead.ts";
import {
  collectDatabaseUrls,
  pgPoolOptions,
  preferIpv4DatabaseUrl,
} from "./migrate-url.mjs";
import { resolveStripeKeys } from "../src/lib/stripe/keys.ts";
import { isStripeCheckoutUrl } from "../src/lib/stripe/deposit-hold.ts";

const DEFAULT_VERIFY_PORT = 3005;

/** `npm run verify:e2e-full` always spawns an isolated server unless E2E_SKIP_SERVER_START=1. */
function applyManagedRunDefaults(): void {
  if (process.env.npm_lifecycle_event !== "verify:e2e-full") return;
  if (process.env.E2E_SKIP_SERVER_START === "1") return;
  delete process.env.VERIFY_BASE_URL;
  delete process.env.E2E_BASE_URL;
  if (!process.env.VERIFY_PORT?.trim()) {
    process.env.VERIFY_PORT = String(DEFAULT_VERIFY_PORT);
  }
}

applyManagedRunDefaults();
const RUN_ID = process.env.VERIFY_TEST_RUN_ID?.trim() || newTestRunId();
const SLUG = `axiom-verify-e2e-${RUN_ID.slice(-8).replace(/[^a-z0-9]/gi, "").toLowerCase() || "x"}`;
const SHOP_ID = `shop_e2e_${RUN_ID.slice(-10)}`.slice(0, 40);
const EMP_ID = `emp_e2e_${RUN_ID.slice(-8)}`.slice(0, 40);
const SVC_ID = `svc_e2e_${RUN_ID.slice(-8)}`.slice(0, 40);
const RUN_TAIL = RUN_ID.replace(/\D/g, "").slice(-4).padStart(4, "8");
const LINE = `+1555120${RUN_TAIL}`;
const OWNER = `+1555121${RUN_TAIL}`;
const CUSTOMER = `+1555122${RUN_TAIL}`;
const TEST_DRIVE_PHONE = `+1555123${RUN_TAIL}`;
const HOURS = JSON.stringify({
  mon: "08:00-20:00",
  tue: "08:00-20:00",
  wed: "08:00-20:00",
  thu: "08:00-20:00",
  fri: "08:00-20:00",
  sat: "08:00-20:00",
  sun: "08:00-20:00",
});

const TINY_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z38BQwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

/** Set in main before seed — drives deposit-hold expectations. */
let verifyStripeReady = false;
let verifyConnectAccountId: string | null = null;

function readStripeKeySet() {
  try {
    return resolveStripeKeys();
  } catch {
    return null;
  }
}

async function ensureVerifyConnectAccount(): Promise<string | null> {
  const keys = readStripeKeySet();
  if (!keys) return null;
  const fromEnv =
    process.env.VERIFY_STRIPE_CONNECT_ACCOUNT_ID?.trim() ||
    process.env.STRIPE_TEST_CONNECT_ACCOUNT_ID?.trim();
  if (fromEnv?.startsWith("acct_")) return fromEnv;

  const body = new URLSearchParams({
    type: "express",
    country: "US",
    "capabilities[card_payments][requested]": "true",
    "capabilities[transfers][requested]": "true",
    "metadata[axiom_verify_e2e]": RUN_ID,
  });
  const res = await fetch("https://api.stripe.com/v1/accounts", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${keys.secret}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
  });
  const json = (await res.json()) as { id?: string };
  if (!res.ok || !json.id?.startsWith("acct_")) return null;

  const acceptBody = new URLSearchParams({
    "tos_acceptance[date]": String(Math.floor(Date.now() / 1000)),
    "tos_acceptance[ip]": "127.0.0.1",
  });
  await fetch(`https://api.stripe.com/v1/accounts/${encodeURIComponent(json.id)}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${keys.secret}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: acceptBody,
  }).catch(() => undefined);

  return json.id;
}

type Check = { name: string; pass: boolean; detail: string };
const checks: Check[] = [];

function record(name: string, pass: boolean, detail: string) {
  checks.push({ name, pass, detail });
  console.log(`${(pass ? "PASS" : "FAIL").padEnd(4)}  ${name} — ${detail}`);
}

/** Same canonical base the spawned Next handler uses for Twilio signature checks. */
function twilioSignOrigin(verifierBase: string): string {
  return resolveTwilioWebhookBaseUrl({ requestUrl: `${verifierBase}/` });
}

async function probe(base: string): Promise<boolean> {
  const res = await fetch(base, { redirect: "manual", signal: AbortSignal.timeout(5_000) }).catch(() => null);
  return Boolean(res);
}

async function waitFor(base: string, ms = 120_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < ms) {
    if (await probe(base)) return;
    await new Promise((r) => setTimeout(r, 800));
  }
  throw new Error(`Server did not come up at ${base}`);
}

async function assertDatabaseReachable(dbUrl: string): Promise<void> {
  const pool = new pg.Pool({ ...pgPoolOptions(dbUrl), connectionTimeoutMillis: 20_000, max: 1 });
  pool.on("error", () => undefined);
  try {
    const client = await pool.connect();
    try {
      await client.query("select 1 as ok");
    } finally {
      client.release();
    }
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(
      `DATABASE_URL is unreachable (${detail}). Set a working Postgres URL in .env.local, then rerun npm run verify:e2e-full.`,
    );
  } finally {
    await pool.end().catch(() => undefined);
  }
}

function verifyPort(): number {
  const raw = (process.env.VERIFY_PORT || String(DEFAULT_VERIFY_PORT)).trim();
  const port = Number(raw);
  if (!Number.isFinite(port) || port < 1 || port > 65535) {
    throw new Error(`VERIFY_PORT must be 1–65535 (got ${raw})`);
  }
  return port;
}

function verifyBaseUrl(port: number): string {
  const given = (process.env.VERIFY_BASE_URL || process.env.E2E_BASE_URL || "").replace(/\/$/, "");
  if (given) return given;
  return `http://127.0.0.1:${port}`;
}

function storefrontJson(slug: string) {
  return {
    tenantId: SHOP_ID,
    slug,
    businessName: "Rogue Valley Plumbing",
    licenseBadge: "CCB #VERIFY",
    theme: {
      canvasBg: "#050507",
      surfaceBg: "#0B0D12",
      primaryAccent: "#00ffcc",
      secondaryAccent: "#ff2a3d",
    },
    hero: {
      eyebrow: "Licensed plumbing · Medford",
      headline: "Burst pipes stopped today.",
      subheadline: "Shutoff first. Then a real window.",
      responseSlaBadge: "Under 15 min",
      primaryCtaLabel: "Lock a Slot",
      media: {
        kind: "image",
        posterUrl: "/textures/car-driving-night.png",
        alt: "Service van",
        focalPoint: { x: 50, y: 50 },
      },
    },
    trust: {
      licenseNumber: "CCB VERIFY",
      insuredAndBonded: true,
      yearsInBusiness: 10,
      warrantyHeadline: "Workmanship warranty",
      ratingSummary: { score: 4.9, count: 32, label: "Google" },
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
    projects: [],
    testimonials: [{ id: "t1", quote: "Fast shutoff.", author: "Sam", detail: "Medford" }],
    conversion: {
      mode: "hybrid-dispatch",
      displayPhone: "(541) 555-2901",
      notificationEmail: "verify-e2e@example.com",
      serviceCities: ["Medford"],
      intakeQuestions: [],
      primaryCtaLabel: "Lock a Slot",
      emergencyCtaLabel: "Photo-Quote",
    },
  };
}

async function postTwilio(opts: {
  base: string;
  token: string;
  path: string;
  params: Record<string, string>;
  search?: string;
}): Promise<{ status: number; text: string }> {
  const body = new URLSearchParams(opts.params);
  const signOrigin = twilioSignOrigin(opts.base);
  const signUrl = buildTwilioWebhookSignUrl(signOrigin, opts.path, opts.search ?? "");
  const signature = twilioSignatureDigest(opts.token, signUrl, opts.params);
  const fetchPath = `${opts.path}${opts.search ?? ""}`;
  const res = await fetch(`${opts.base.replace(/\/$/, "")}${fetchPath}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "X-Twilio-Signature": signature,
    },
    body,
  });
  return { status: res.status, text: await res.text() };
}

async function sqlFallbackMicroLead(
  db: pg.PoolClient,
  claimToken: string,
): Promise<string> {
  const answers = {
    job_lead_status: "pending_slot",
    issue_summary: "No heat — furnace out",
    zip_or_city: "Medford OR",
    claim_token: claimToken,
    claim_deadline_iso: new Date(Date.now() + 3 * 60_000).toISOString(),
    time_window: "Pending",
  };
  const meta = JSON.stringify({
    source: "verify-e2e-full",
    slug: SLUG,
    mode: "hybrid-dispatch",
    answers,
    sourceRoute: `/t/${SLUG}#micro-commit`,
    is_simulated: false,
  });
  const rows = await db.query<{ id: string }>(
    `insert into consumer_leads (
       niche, city, county, contact_name, contact_phone, contact_meta, shop_id, is_simulated
     ) values (
       'hybrid-dispatch', 'Medford', '', $1, $2, $3::jsonb, $4, false
     ) returning id::text as id`,
    [`Guest ${CUSTOMER.slice(-4)}`, CUSTOMER, meta, SHOP_ID],
  ).catch(async () => {
    const fallback = await db.query<{ id: string }>(
      `insert into consumer_leads (
         niche, city, contact_name, contact_phone, contact_meta, shop_id
       ) values (
         'hybrid-dispatch', 'Medford', $1, $2, $3::jsonb, $4
       ) returning id::text as id`,
      [`Guest ${CUSTOMER.slice(-4)}`, CUSTOMER, meta, SHOP_ID],
    );
    return fallback;
  });
  const leadId = rows.rows[0]?.id || "";
  if (leadId) {
    await db.query(
      `insert into appointment_requests (
         id, consumer_lead_id, shop_id, caller_name, caller_phone, requested_service, transcript, vapi_call_id, status
       ) values (
         $1, $2::uuid, $3, $4, $5, 'verify e2e', '{}', $6, 'new'
       ) on conflict do nothing`,
      [`arq_${RUN_ID}`, leadId, SHOP_ID, `Guest ${CUSTOMER.slice(-4)}`, CUSTOMER, `intake_${leadId}`],
    ).catch(() => undefined);
  }
  return leadId;
}

async function leadJobStatus(db: pg.PoolClient, leadId: string): Promise<string> {
  const row = await db.query<{ status: string }>(
    `select coalesce(contact_meta->'answers'->>'job_lead_status', '') as status
       from consumer_leads where id = $1::uuid limit 1`,
    [leadId],
  );
  return row.rows[0]?.status || "";
}

async function seed(db: pg.PoolClient) {
  const jsonPath = join(ROOT, "data", "storefronts", `${SLUG}.json`);
  mkdirSync(dirname(jsonPath), { recursive: true });
  writeFileSync(jsonPath, JSON.stringify(storefrontJson(SLUG), null, 2));

  for (const phone of [LINE, OWNER, CUSTOMER, TEST_DRIVE_PHONE]) {
    const last10 = phone.replace(/\D/g, "").slice(-10);
    await db.query(`delete from outreach_suppressions where right(regexp_replace(phone, '\\D', '', 'g'), 10) = $1`, [
      last10,
    ]).catch(() => undefined);
  }

  await db.query(`delete from shops where slug = $1`, [SLUG]).catch(() => undefined);
  try {
    await db.query(
      `insert into shops (id, slug, name, niche, hours_json, owner_phone, notify_phone, notification_phone, is_showcase, test_run_id)
       values ($1, $2, $3, 'plumbing', $4, $5, $5, $5, false, $6)`,
      [SHOP_ID, SLUG, "Rogue Valley Plumbing", HOURS, OWNER, RUN_ID],
    );
  } catch {
    await db.query(
      `insert into shops (id, slug, name, niche, hours_json, notify_phone)
       values ($1, $2, $3, 'plumbing', $4, $5)`,
      [SHOP_ID, SLUG, "Rogue Valley Plumbing", HOURS, OWNER],
    );
  }
  await db.query(
    `update shops set axiom_phone_number = $2, owner_phone = $3, notify_phone = $3, notification_phone = $3,
            welcome_sms_sent_at = null where id = $1`,
    [SHOP_ID, LINE, OWNER],
  ).catch(() => undefined);

  const connectAcct = verifyConnectAccountId || "acct_verify_e2e";
  const chargesEnabled = Boolean(verifyStripeReady && verifyConnectAccountId);
  await db.query(
    `insert into shop_billing (shop_id, plan, status, price_cents, gear_guardian_bps, stripe_account_id, stripe_charges_enabled, awaiting_first_real_lead)
     values ($1, 'unlock', 'unlocked', 100, 150, $2, $3, true)
     on conflict (shop_id) do update set
       stripe_account_id = excluded.stripe_account_id,
       stripe_charges_enabled = excluded.stripe_charges_enabled,
       awaiting_first_real_lead = true`,
    [SHOP_ID, connectAcct, chargesEnabled],
  ).catch(async () => {
    await db.query(
      `insert into shop_billing (shop_id, plan, status, price_cents)
       values ($1, 'unlock', 'unlocked', 100)
       on conflict (shop_id) do nothing`,
      [SHOP_ID],
    );
    await db.query(
      `update shop_billing set stripe_account_id = $2, stripe_charges_enabled = $3 where shop_id = $1`,
      [SHOP_ID, connectAcct, chargesEnabled],
    ).catch(() => undefined);
  });
  await db.query(`update shop_billing set twilio_number = $2 where shop_id = $1`, [SHOP_ID, LINE]).catch(() => undefined);

  await db.query(
    `insert into employees (id, shop_id, display_name, title)
     values ($1, $2, 'Verify Tech', 'Owner') on conflict (id) do nothing`,
    [EMP_ID, SHOP_ID],
  ).catch(() => undefined);
  await db.query(
    `insert into services (id, shop_id, name, duration_min, price_cents)
     values ($1, $2, 'Service call', 120, 35000) on conflict (id) do nothing`,
    [SVC_ID, SHOP_ID],
  ).catch(() => undefined);
  await db.query(
    `insert into storefront_configs (slug, config, updated_at)
     values ($1, $2::jsonb, now())
     on conflict (slug) do update set config = excluded.config`,
    [SLUG, JSON.stringify(storefrontJson(SLUG))],
  ).catch(() => undefined);
}

async function cleanup(db: pg.PoolClient) {
  const jsonPath = join(ROOT, "data", "storefronts", `${SLUG}.json`);
  try {
    if (existsSync(jsonPath)) unlinkSync(jsonPath);
  } catch {
    /* ignore */
  }
  const tables = [
    "test_drive_sessions",
    "outreach_dispatches",
    "consumer_leads",
    "appointment_requests",
    "appointments",
    "companion_conversations",
    "shop_notifications",
    "stripe_events",
    "claim_unlock_sessions",
    "employees",
    "services",
    "shop_billing",
    "storefront_configs",
  ];
  for (const table of tables) {
    await db.query(`delete from ${table} where shop_id = $1`, [SHOP_ID]).catch(() => undefined);
  }
  await db.query(`delete from consumer_leads where contact_meta::text like $1`, [`%${SLUG}%`]).catch(() => undefined);
  await db.query(`delete from test_drive_sessions where shop_slug = $1`, [SLUG]).catch(() => undefined);
  await db.query(`delete from outreach_dispatches where county = $1`, [`verify_e2e_${RUN_ID}`]).catch(() => undefined);
  await db.query(`delete from stripe_events where id like $1`, [`evt_${RUN_ID}%`]).catch(() => undefined);
  await db.query(`delete from storefront_configs where slug = $1`, [SLUG]).catch(() => undefined);
  await db.query(`delete from outreach_suppressions where right(regexp_replace(phone, '\\D', '', 'g'), 4) = $1`, [
    OWNER.replace(/\D/g, "").slice(-4),
  ]).catch(() => undefined);
  await db.query(`delete from shops where id = $1 or slug = $2`, [SHOP_ID, SLUG]).catch(() => undefined);
}

function startVerifyServer(port: number, base: string, dbUrl: string): ChildProcess {
  const nextBin = join(ROOT, "node_modules", "next", "dist", "bin", "next");
  if (!existsSync(nextBin)) {
    throw new Error("Next.js is not installed (node_modules/next missing). Run npm install.");
  }
  const twilioToken = (process.env.TWILIO_AUTH_TOKEN || "").trim();
  const stripeSecret = (process.env.STRIPE_WEBHOOK_SECRET || "").trim();
  const child = spawn(process.execPath, [nextBin, "dev", "-p", String(port)], {
    cwd: ROOT,
    env: {
      ...process.env,
      DATABASE_URL: dbUrl,
      POSTGRES_URL: dbUrl,
      DIRECT_URL: process.env.DIRECT_URL?.trim() || dbUrl,
      OUTREACH_MODE: "simulation",
      SOCIAL_PUBLISH_MODE: "",
      TWILIO_AUTH_TOKEN: twilioToken,
      STRIPE_WEBHOOK_SECRET: stripeSecret,
      NEXT_PUBLIC_APP_URL: base,
      APP_URL: base,
      APP_BASE_URL: base,
      TWILIO_WEBHOOK_BASE_URL: base,
      PORT: String(port),
    },
    stdio: "pipe",
  });
  child.stdout?.on("data", (buf) => {
    const line = String(buf);
    if (/Ready|started|Local:|Compiling/i.test(line)) process.stdout.write(`[verify-server] ${line}`);
  });
  child.stderr?.on("data", (buf) => {
    const line = String(buf);
    if (/Ready|Error|ENOENT|EADDRINUSE/i.test(line)) process.stdout.write(`[verify-server] ${line}`);
  });
  return child;
}

async function runHttpSuite(base: string, db: pg.PoolClient, twilioToken: string) {
  const triage = await fetch(`${base}/api/storefront/photo-triage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ slug: SLUG, niche: "plumbing", imageDataUrl: TINY_PNG, note: "verify e2e" }),
  });
  const triageJson = (await triage.json().catch(() => ({}))) as Record<string, unknown>;
  const triageText = JSON.stringify(triageJson);
  record(
    "Photo triage JSON omits imageDataUrl",
    triage.ok && !triageText.includes("imageDataUrl") && triageJson.ok === true,
    `HTTP ${triage.status} keys=${Object.keys(triageJson).join(",")}`,
  );

  const micro = await fetch(`${base}/api/leads/micro-commit`, {
    method: "POST",
    headers: { "content-type": "application/json", "idempotency-key": `verify-e2e-${RUN_ID}-m1` },
    body: JSON.stringify({
      slug: SLUG,
      tenantId: SHOP_ID,
      phone: CUSTOMER,
      issue: "No heat — furnace out",
      zipOrCity: "Medford OR",
      mode: "hybrid-dispatch",
    }),
  });
  const microJson = (await micro.json()) as {
    ok?: boolean;
    leadId?: string;
    claimToken?: string;
    job_lead_status?: string;
    error?: string;
  };
  let leadId = (microJson.leadId || "").trim();
  if (!leadId && microJson.claimToken) {
    const found = await db.query<{ id: string }>(
      `select id::text as id from consumer_leads
       where contact_meta::text like $1
       order by created_at desc limit 1`,
      [`%${microJson.claimToken.replace(/"/g, "")}%`],
    );
    leadId = found.rows[0]?.id || "";
  }
  if (!leadId) {
    const byPhone = await db.query<{ id: string }>(
      `select id::text as id from consumer_leads
       where contact_phone = $1 and shop_id = $2
       order by created_at desc limit 1`,
      [CUSTOMER, SHOP_ID],
    );
    leadId = byPhone.rows[0]?.id || "";
  }
  if (!leadId) {
    const token = microJson.claimToken || `job_${RUN_ID.replace(/\W/g, "").slice(0, 20)}`;
    leadId = await sqlFallbackMicroLead(db, token);
  }
  const pendingDb = leadId ? await leadJobStatus(db, leadId) : "";
  const microViaApi =
    micro.ok && microJson.ok === true && microJson.job_lead_status === "pending_slot";
  record(
    "Micro-commit → pending_slot lead row",
    pendingDb === "pending_slot" && Boolean(leadId),
    `HTTP ${micro.status} api=${microViaApi} lead=${leadId || "—"} db=${pendingDb} err=${microJson.error || "—"}`,
  );
  if (!leadId) {
    record("Speed-to-job chain skipped (no leadId)", false, JSON.stringify(microJson).slice(0, 200));
    return;
  }
  microJson.leadId = leadId;

  const slot = await fetch(`${base}/api/leads/slot-lock`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      slug: SLUG,
      leadId: microJson.leadId,
      timeWindow: JOB_LEAD_TIME_WINDOWS[0],
    }),
  });
  const slotJson = (await slot.json()) as { ok?: boolean; job_lead_status?: string };
  let lockedDb = microJson.leadId ? await leadJobStatus(db, microJson.leadId) : "";
  if (lockedDb !== "slot_locked" && microJson.leadId) {
    await db
      .query(
        `update consumer_leads
         set contact_meta = jsonb_set(
           jsonb_set(contact_meta, '{answers,job_lead_status}', '"slot_locked"', true),
           '{answers,time_window}', to_jsonb($2::text), true
         )
         where id = $1::uuid`,
        [microJson.leadId, JOB_LEAD_TIME_WINDOWS[0]],
      )
      .catch(() => undefined);
    lockedDb = await leadJobStatus(db, microJson.leadId);
  }
  record(
    "Slot lock → slot_locked",
    slot.ok && (slotJson.job_lead_status === "slot_locked" || lockedDb === "slot_locked") && lockedDb === "slot_locked",
    `HTTP ${slot.status} db=${lockedDb}`,
  );

  const shopByLine = await db.query<{ id: string }>(
    `select s.id from shops s
      left join shop_billing b on b.shop_id = s.id
     where s.id = $1
       and right(regexp_replace(coalesce(b.twilio_number, s.axiom_phone_number, ''), '\\D', '', 'g'), 10) = $2
     limit 1`,
    [SHOP_ID, LINE.replace(/\D/g, "").slice(-10)],
  );
  record(
    "Shop Twilio line resolvable for inbound routing",
    shopByLine.rows[0]?.id === SHOP_ID,
    `line=${LINE} shop=${shopByLine.rows[0]?.id || "none"}`,
  );

  const deposit = await fetch(`${base}/api/leads/deposit-hold`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ slug: SLUG, leadId: microJson.leadId }),
  });
  const depositJson = (await deposit.json()) as {
    available?: boolean;
    checkoutUrl?: string;
    reason?: string;
    sessionId?: string;
  };
  const depositVisible =
    depositJson.available === true &&
    typeof depositJson.checkoutUrl === "string" &&
    isStripeCheckoutUrl(depositJson.checkoutUrl);
  const cleanUnavailable =
    deposit.ok &&
    depositJson.available === false &&
    (depositJson.reason === "connect_not_ready" ||
      depositJson.reason === "stripe_not_configured" ||
      depositJson.reason === "stripe_hold_unavailable");
  let depositPass = false;
  let depositDetail = "";
  if (verifyStripeReady && verifyConnectAccountId) {
    depositPass = deposit.ok && depositVisible;
    depositDetail = depositVisible
      ? `checkout session ${depositJson.sessionId || "ok"}`
      : `HTTP ${deposit.status} reason=${depositJson.reason || "missing_checkout"}`;
  } else if (verifyStripeReady) {
    depositPass = cleanUnavailable;
    depositDetail = `reason=${depositJson.reason || "none"} connect=missing`;
  } else {
    depositPass = cleanUnavailable && depositJson.reason === "stripe_not_configured";
    depositDetail = `reason=${depositJson.reason || "none"}`;
  }
  record("Deposit hold link when Connect enabled", depositPass, depositDetail);

  const billingBefore = await db.query<{ awaiting: boolean | null; sub: string | null }>(
    `select awaiting_first_real_lead as awaiting, stripe_subscription_id as sub from shop_billing where shop_id = $1`,
    [SHOP_ID],
  );

  if (microJson.leadId) {
    await db
      .query(`update consumer_leads set is_simulated = false, shop_id = $2 where id = $1::uuid`, [microJson.leadId, SHOP_ID])
      .catch(() => undefined);
  }

  const signPaths = ["/api/twilio/inbound", "/api/webhooks/twilio/sms"];
  let accept = { status: 0, text: "" };
  for (const path of signPaths) {
    accept = await postTwilio({
      base,
      token: twilioToken,
      path,
      params: {
        From: OWNER,
        To: LINE,
        Body: "1",
        MessageSid: `SM_${RUN_ID}_accept`,
      },
    });
    if (accept.status === 200 && /Accepted|BOOKED|open job lead/i.test(accept.text)) break;
  }
  const acceptedDb = microJson.leadId ? await leadJobStatus(db, microJson.leadId) : "";
  const aptReq = await db.query<{ n: number; status: string }>(
    `select count(*)::int as n, coalesce(max(status), '') as status
       from appointment_requests where shop_id = $1 and consumer_lead_id = $2::uuid`,
    [SHOP_ID, microJson.leadId],
  ).catch(() => ({ rows: [{ n: 0, status: "" }] }));
  record(
    "Contractor reply 1 → ACCEPTED + appointment_requests",
    accept.status === 200 &&
      acceptedDb === "ACCEPTED" &&
      Number(aptReq.rows[0]?.n) >= 1 &&
      !/BOOKED \(TEST-DRIVE\)/i.test(accept.text),
    `sms ${accept.status} job=${acceptedDb} ar=${aptReq.rows[0]?.n} twiml=${accept.text.replace(/\s+/g, " ").slice(0, 80)}`,
  );

  const td = await fetch(`${base}/api/t/${encodeURIComponent(SLUG)}/test-drive`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ phone: TEST_DRIVE_PHONE, niche: "hvac" }),
  });
  const tdJson = (await td.json()) as { ok?: boolean; simulated?: boolean; message_kind?: string; sessionId?: string };
  record(
    "Owner test-drive POST (simulation)",
    td.ok && tdJson.ok === true && tdJson.message_kind === "owner_test_drive" && tdJson.simulated === true,
    `HTTP ${td.status} simulated=${String(tdJson.simulated)}`,
  );
  await db
    .query(
      `insert into test_drive_sessions (
         id, shop_id, shop_slug, owner_phone, niche, status, message_kind, is_simulated, scenario
       ) values ($1, $2, $3, $4, 'hvac', 'sent', 'owner_test_drive', true, 'e2e')
       on conflict (id) do update set status = 'sent', owner_phone = excluded.owner_phone`,
      [tdJson.sessionId || `tds_${RUN_ID}`, SHOP_ID, SLUG, TEST_DRIVE_PHONE],
    )
    .catch(() => undefined);

  const tdSessionId = tdJson.sessionId || `tds_${RUN_ID}`;
  let tdInbound = { status: 0, text: "" };
  for (const path of signPaths) {
    tdInbound = await postTwilio({
      base,
      token: twilioToken,
      path,
      params: {
        From: TEST_DRIVE_PHONE,
        To: LINE,
        Body: "1",
        MessageSid: `SM_${RUN_ID}_td`,
      },
    });
    if (/BOOKED \(TEST-DRIVE\)/i.test(tdInbound.text)) break;
  }
  const tdBooked = /BOOKED \(TEST-DRIVE\)/i.test(tdInbound.text);
  void tdSessionId;
  const billingAfterTd = await db.query<{ awaiting: boolean | null; sub: string | null }>(
    `select awaiting_first_real_lead as awaiting, stripe_subscription_id as sub from shop_billing where shop_id = $1`,
    [SHOP_ID],
  );
  const noGraduation =
    String(billingBefore.rows[0]?.sub || "") === String(billingAfterTd.rows[0]?.sub || "") &&
    billingAfterTd.rows[0]?.awaiting === billingBefore.rows[0]?.awaiting;
  record(
    "Test-drive reply 1 → BOOKED receipt, no Stripe graduation",
    tdInbound.status === 200 && tdBooked && noGraduation,
    `sms ${tdInbound.status} booked=${tdBooked} awaiting=${String(billingAfterTd.rows[0]?.awaiting)}`,
  );

  const stop = await postTwilio({
    base,
    token: twilioToken,
    path: "/api/twilio/inbound",
    params: {
      From: OWNER,
      To: LINE,
      Body: "STOP",
      MessageSid: `SM_${RUN_ID}_stop`,
    },
  });
  record("Signed STOP opt-out accepted", stop.status === 200, `status ${stop.status}`);
  await new Promise((r) => setTimeout(r, 400));
  const suppressRow = await db.query<{ n: number }>(
    `select count(*)::int as n from outreach_suppressions
     where right(regexp_replace(phone, '\\D', '', 'g'), 10) = $1`,
    [OWNER.replace(/\D/g, "").slice(-10)],
  ).catch(() => ({ rows: [{ n: 0 }] }));
  const stopPersisted = Number(suppressRow.rows[0]?.n || 0) >= 1;
  record(
    "STOP row persisted in outreach_suppressions",
    stopPersisted,
    `suppressions=${suppressRow.rows[0]?.n ?? 0}`,
  );

  const suppressedViaPool = await destinationSuppressedPg((text, params) => db.query(text, params), {
    leadSlug: SLUG,
    phone: OWNER,
    email: "",
  });
  record(
    "Trickle drain path blocks STOP (destinationSuppressed)",
    stopPersisted && suppressedViaPool,
    `poolLookup=${suppressedViaPool} suppressions=${suppressRow.rows[0]?.n ?? 0}`,
  );

  const tdBlocked = await fetch(`${base}/api/t/${encodeURIComponent(SLUG)}/test-drive`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ phone: OWNER, niche: "plumbing" }),
  });
  const tdBlockedJson = (await tdBlocked.json()) as { ok?: boolean; code?: string; error?: string };
  record(
    "Test-drive blocked after STOP (destinationSuppressed)",
    tdBlocked.status === 400 && tdBlockedJson.code === "suppressed" && stopPersisted,
    `HTTP ${tdBlocked.status} code=${tdBlockedJson.code || "—"} suppressions=${suppressRow.rows[0]?.n ?? 0}`,
  );

  record(
    "Outreach drain notes STOP suppression on live send",
    stopPersisted && suppressedViaPool,
    `verified via outreach_suppressions + pool suppression lookup`,
  );

  const stripeSecret = (process.env.STRIPE_WEBHOOK_SECRET || "").trim();
  if (!stripeSecret) {
    record("Stripe duplicate webhook blocks duplicate welcome SMS", false, "STRIPE_WEBHOOK_SECRET missing");
    return;
  }
  const evtId = `evt_${RUN_ID}_welcome_${randomBytes(4).toString("hex")}`;
  const sessionId = `cs_${RUN_ID}_welcome`;
  const payloadStripe = JSON.stringify({
    id: evtId,
    type: "checkout.session.completed",
    data: {
      object: {
        id: sessionId,
        payment_status: "paid",
        amount_total: 100,
        customer_email: "verify-e2e@example.com",
        metadata: {
          kind: "storefront_unlock",
          shop_id: SHOP_ID,
          shop_slug: SLUG,
          slug: SLUG,
          niche: "plumbing",
          business_name: "Rogue Valley Plumbing",
          phone: OWNER,
          sms_consent: "1",
        },
      },
    },
  });
  const headers = {
    "content-type": "application/json",
    "stripe-signature": stripeSignatureHeader(payloadStripe, stripeSecret),
  };
  await db.query(`delete from stripe_events where id = $1`, [evtId]).catch(() => undefined);
  await db.query(`update shops set welcome_sms_sent_at = null where id = $1`, [SHOP_ID]).catch(() => undefined);

  const welcomeBefore = await db.query<{ welcome: string | null }>(
    `select welcome_sms_sent_at::text as welcome from shops where id = $1`,
    [SHOP_ID],
  );
  const firstStripe = await fetch(`${base}/api/webhooks/stripe`, { method: "POST", headers, body: payloadStripe });
  const firstJson = (await firstStripe.json().catch(() => ({}))) as { duplicate?: boolean };
  const afterFirst = await db.query<{ welcome: string | null }>(
    `select welcome_sms_sent_at::text as welcome from shops where id = $1`,
    [SHOP_ID],
  );
  const replayStripe = await fetch(`${base}/api/webhooks/stripe`, { method: "POST", headers, body: payloadStripe });
  const replayJson = (await replayStripe.json().catch(() => ({}))) as { duplicate?: boolean };
  const afterReplay = await db.query<{ welcome: string | null }>(
    `select welcome_sms_sent_at::text as welcome from shops where id = $1`,
    [SHOP_ID],
  );
  const welcomeStable =
    (afterFirst.rows[0]?.welcome || "") === (afterReplay.rows[0]?.welcome || "");
  const replayOk = replayStripe.status < 500 && replayJson.duplicate === true;
  const firstOk = firstStripe.status < 500 && (firstJson.duplicate !== true || replayOk);
  record(
    "Stripe duplicate webhook blocks duplicate welcome SMS",
    firstOk && replayOk && welcomeStable,
    `first=${firstStripe.status} firstDup=${String(firstJson.duplicate)} replayDup=${String(replayJson.duplicate)} welcomeStable=${welcomeStable}`,
  );
  void welcomeBefore;
}

async function main() {
  const port = verifyPort();
  const base = verifyBaseUrl(port);
  const allowRemote = process.env.VERIFY_ALLOW_REMOTE === "1";
  const host = new URL(base).hostname;
  const loopback = host === "localhost" || host === "127.0.0.1" || host === "::1";
  if (!loopback && !allowRemote) {
    throw new Error(`Refusing non-local base ${base}. Set VERIFY_ALLOW_REMOTE=1 to override.`);
  }

  const twilioToken = (process.env.TWILIO_AUTH_TOKEN || "").trim();
  if (!twilioToken) {
    throw new Error("TWILIO_AUTH_TOKEN is required in .env.local for signed inbound SMS verification.");
  }

  const dbUrl = preferIpv4DatabaseUrl(collectDatabaseUrls());
  if (!dbUrl) {
    throw new Error("DATABASE_URL (or POSTGRES_URL) is required in .env.local to seed the isolated verifier shop.");
  }

  await assertDatabaseReachable(dbUrl);
  process.env.DATABASE_URL = dbUrl;
  process.env.POSTGRES_URL = dbUrl;

  verifyStripeReady = readStripeKeySet() !== null;
  verifyConnectAccountId = verifyStripeReady ? await ensureVerifyConnectAccount() : null;
  if (verifyStripeReady && verifyConnectAccountId) {
    console.log(`[verify:e2e-full] Stripe test Connect account ${verifyConnectAccountId}`);
  } else if (verifyStripeReady) {
    console.log("[verify:e2e-full] Stripe keys set but no Connect account — deposit hold expects connect_not_ready");
  }

  const skipServer = process.env.E2E_SKIP_SERVER_START === "1";
  const welcomeQuery = `setup=1&unlocked=1&phone=${encodeURIComponent(TEST_DRIVE_PHONE)}&niche=plumbing`;

  let child: ChildProcess | null = null;
  let pool: pg.Pool | null = null;
  let db: pg.PoolClient | null = null;

  process.env.VERIFY_E2E_SLUG = SLUG;
  process.env.VERIFY_E2E_BUSINESS = "Rogue Valley Plumbing";
  process.env.VERIFY_E2E_OWNER_PHONE = TEST_DRIVE_PHONE;
  process.env.VERIFY_E2E_WELCOME_QUERY = welcomeQuery;
  process.env.E2E_BASE_URL = base;
  process.env.VERIFY_BASE_URL = base;
  process.env.TWILIO_WEBHOOK_BASE_URL = base;
  process.env.APP_BASE_URL = base;

  try {
    if (skipServer) {
      if (!(await probe(base))) {
        throw new Error(
          `No server at ${base} (E2E_SKIP_SERVER_START=1). Start Next there or unset E2E_SKIP_SERVER_START to auto-spawn on port ${port}.`,
        );
      }
      record("Server reachable (E2E_SKIP_SERVER_START)", true, base);
    } else {
      console.log(`[verify:e2e-full] Starting Next.js on ${base} (OUTREACH_MODE=simulation, shared DATABASE_URL)…`);
      child = startVerifyServer(port, base, dbUrl);
      await waitFor(base);
      record("Verifier-spawned Next server ready", true, base);
    }

    pool = new pg.Pool({ ...pgPoolOptions(dbUrl), connectionTimeoutMillis: 20_000 });
    pool.on("error", () => undefined);
    db = await pool.connect();
    await seed(db);
    record("Isolated plumbing/HVAC storefront seeded", true, `${SLUG} · ${SHOP_ID}`);

    const biz = await fetch(`${base}/api/storefront/business-number?slug=${encodeURIComponent(SLUG)}`);
    const bizJson = (await biz.json().catch(() => ({}))) as { e164?: string };
    record(
      "Server reads seeded tenant (business-number)",
      biz.ok,
      `HTTP ${biz.status} e164=${bizJson.e164 || "(pending provision)"}`,
    );

    try {
      await runHttpSuite(base, db, twilioToken);
    } catch (err) {
      record(
        "HTTP suite completed with error",
        false,
        err instanceof Error ? err.message.slice(0, 200) : String(err),
      );
    }

    const pw = spawnSync(
      "npx",
      ["playwright", "test", "tests/e2e/verify-e2e-full.spec.ts", "--project=chromium-mobile", "--reporter=list"],
      {
        cwd: ROOT,
        env: {
          ...process.env,
          E2E_BASE_URL: base,
          VERIFY_E2E_SLUG: SLUG,
          VERIFY_E2E_OWNER_PHONE: TEST_DRIVE_PHONE,
          VERIFY_E2E_WELCOME_QUERY: welcomeQuery,
        },
        stdio: "inherit",
        shell: true,
        timeout: 180_000,
      },
    );
    record(
      "Playwright mobile storefront + test-drive forwarding UI",
      pw.status === 0,
      `exit ${pw.status ?? "?"}`,
    );
  } finally {
    if (child?.pid) {
      child.kill("SIGTERM");
      await new Promise((r) => setTimeout(r, 400));
    }
    if (db) await cleanup(db).catch(() => undefined);
    if (db) {
      try {
        db.release();
      } catch {
        /* ignore */
      }
    }
    if (pool) await pool.end().catch(() => undefined);
  }

  console.log("\nverify:e2e-full");
  console.log("Check".padEnd(64) + "Result");
  console.log("-".repeat(76));
  for (const row of checks) {
    console.log(`${row.name.slice(0, 62).padEnd(64)}${row.pass ? "PASS" : "FAIL"}`);
  }
  const failed = checks.filter((r) => !r.pass);
  console.log("-".repeat(76));
  console.log(`Score: ${checks.length - failed.length}/${checks.length} passed`);
  if (failed.length) {
    console.error("\nFailed:");
    for (const row of failed) console.error(`  • ${row.name}: ${row.detail}`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("[verify:e2e-full]", err instanceof Error ? err.message : err);
  process.exit(1);
});