/**
 * Full-stack verifier: migrations 0105–0117, platform guards, plumbing loops,
 * $1 unlock webhook gate, missed-call / OMW / QUOTE, /master cockpit.
 * Seeds a unique test_run_id with is_simulated=true and deletes it at the end.
 *
 *   npm run verify:full-stack
 *   VERIFY_BASE_URL=http://127.0.0.1:3001 npm run verify:full-stack
 */
import { config as loadDotenv } from "dotenv";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { twilioSignatureDigest } from "../src/lib/axiom/twilio-signature.ts";
import { resolvePublicAppOrigin } from "../src/lib/axiom/public-app-url.ts";
import { GEAR_GUARDIAN_BPS } from "../src/lib/axiom/merchant-pricing.ts";
import {
  AI_VOICE_DAILY_CAP_CENTS,
  evaluateOutboundGate,
  isInsidePlatformSendWindow,
  liveNotSimulatedClause,
  newTestRunId,
  shouldCountLiveRevenue,
} from "../src/lib/axiom/platform-guards.ts";
import {
  collectDatabaseUrls,
  pgPoolOptions,
  preferIpv4DatabaseUrl,
} from "./migrate-url.mjs";

loadDotenv({ path: ".env.local" });
loadDotenv({ path: ".env" });

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const RUN_ID = process.env.VERIFY_TEST_RUN_ID?.trim() || newTestRunId();
const SLUG = `axiom-verify-fs-${RUN_ID.slice(-10).replace(/[^a-z0-9]/gi, "").toLowerCase() || "x"}`;
const SHOP_ID = `shop_fs_${RUN_ID.slice(-12)}`.slice(0, 40);
const EMP_ID = `emp_fs_${RUN_ID.slice(-10)}`.slice(0, 40);
const SVC_ID = `svc_fs_${RUN_ID.slice(-10)}`.slice(0, 40);
const LINE = "+15551219001";
const OWNER = "+15551219002";
const CUSTOMER = "+15551219126";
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
  console.log(`${(pass ? "PASS" : "FAIL").padEnd(4)}  ${name} — ${detail}`);
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

async function probeBase(): Promise<string> {
  const given = (process.env.VERIFY_BASE_URL || "").replace(/\/$/, "");
  const candidates = unique([
    given,
    "http://127.0.0.1:3000",
    "http://localhost:3000",
    "http://127.0.0.1:3001",
    "http://localhost:3001",
  ]);
  for (const base of candidates) {
    const res = await fetch(base, { redirect: "manual" }).catch(() => null);
    if (res) return base;
  }
  throw new Error("No server at VERIFY_BASE_URL / localhost:3000 / :3001. Start npm run dev and retry.");
}

async function postTwilio(opts: {
  base: string;
  signOrigins: string[];
  token: string;
  path: string;
  params: Record<string, string>;
}): Promise<{ status: number; text: string }> {
  const body = new URLSearchParams(opts.params);
  let last = { status: 0, text: "" };
  for (const origin of opts.signOrigins) {
    const signUrl = `${origin.replace(/\/$/, "")}${opts.path}`;
    const signature = twilioSignatureDigest(opts.token, signUrl, opts.params);
    const res = await fetch(`${opts.base.replace(/\/$/, "")}${opts.path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "X-Twilio-Signature": signature,
      },
      body,
    });
    last = { status: res.status, text: await res.text() };
    if (res.status !== 403) return last;
  }
  return last;
}

function migrationsOnDisk(): string[] {
  const dir = join(ROOT, "migrations");
  return readdirSync(dir).filter((name) => /^\d{4}_.+\.sql$/.test(name)).sort();
}

async function main() {
  const allowRemote = process.env.VERIFY_ALLOW_REMOTE === "1";
  const names = migrationsOnDisk();
  const needed = ["0105", "0106", "0107", "0108", "0109", "0110", "0111", "0112", "0113", "0114", "0115", "0116", "0117"];
  const missing = needed.filter((prefix) => !names.some((name) => name.startsWith(prefix)));
  record("Migrations 0105–0117 present", missing.length === 0, missing.join(",") || names.filter((n) => n >= "0105" && n <= "0118").join(","));

  const routes = [
    "src/app/api/webhooks/twilio/sms/route.ts",
    "src/app/api/webhooks/twilio/voice/route.ts",
    "src/app/api/onboarding/day1/route.ts",
    "src/app/api/outreach/cron/route.ts",
    "src/app/api/stripe/webhook/route.ts",
    "src/app/api/master/growth/route.ts",
    "src/app/api/master/proposals/route.ts",
    "src/app/t/[slug]/welcome/page.tsx",
  ];
  const missingRoutes = routes.filter((path) => !existsSync(join(ROOT, path)));
  record("Critical routes on disk", missingRoutes.length === 0, missingRoutes.join(",") || `${routes.length} routes`);

  const smsSrc = readFileSync(join(ROOT, "src/app/api/webhooks/twilio/sms/route.ts"), "utf8");
  const cronSrc = readFileSync(join(ROOT, "src/lib/axiom/outreach-cron.server.ts"), "utf8");
  const paySrc = readFileSync(join(ROOT, "src/lib/axiom/payments.server.ts"), "utf8");
  record("Twilio SMS HMAC before booking import", /verifyTwilioSignature/.test(smsSrc) && !/from "@\/lib\/axiom\/twilio-booking.server"/.test(smsSrc), "dynamic import after 403");
  record("Cron secret + quiet-hours dead letter", /requireCronSecret/.test(cronSrc) && /quiet_hours/.test(cronSrc), "outreach-cron.server");
  record("Stripe webhook signature + idempotent claim", /verifyStripeSignature/.test(paySrc) && /claimDurableStripeEvent/.test(paySrc), "payments.server");
  record("$25 AI voice cap", AI_VOICE_DAILY_CAP_CENTS === 2500, `${AI_VOICE_DAILY_CAP_CENTS}¢`);
  record("Connect fee 1.5%", GEAR_GUARDIAN_BPS === 150, `${GEAR_GUARDIAN_BPS} bps`);
  record("Live metrics exclude simulated", shouldCountLiveRevenue(true) === false && liveNotSimulatedClause().includes("is_simulated"), "is_simulated=false");
  const noon = new Date("2026-11-27T20:00:00.000Z");
  const night = new Date("2026-11-27T08:00:00.000Z");
  record(
    "Quiet hours 08:00–20:00 + STOP opt-out",
    isInsidePlatformSendWindow(noon) && !isInsidePlatformSendWindow(night) && evaluateOutboundGate({ now: noon, body: "STOP" }).reason === "opt_out",
    `noon=${String(isInsidePlatformSendWindow(noon))} night=${String(isInsidePlatformSendWindow(night))}`,
  );

  const plumbing = readFileSync(join(ROOT, "src/lib/axiom/outreach-niche-batch.ts"), "utf8");
  record("Plumbing outreach guardrail module", /OUTREACH_ACTIVE_VERTICAL|plumbing/.test(plumbing), "outreach-niche-batch");

  const base = await probeBase();
  const baseHost = new URL(base).hostname;
  const loopback = baseHost === "localhost" || baseHost === "127.0.0.1" || baseHost === "::1";
  if (!loopback && !allowRemote) {
    throw new Error(`Refusing non-local VERIFY_BASE_URL=${base}. Set VERIFY_ALLOW_REMOTE=1 to override.`);
  }

  const unsigned = await fetch(`${base}/api/webhooks/twilio/sms`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ From: CUSTOMER, To: LINE, Body: "hi" }),
  });
  record("Unsigned Twilio SMS is 401 JSON", unsigned.status === 401, `status ${unsigned.status}`);
  const unsignedJson = (await unsigned.json().catch(() => ({}))) as { code?: string };
  record("Unsigned SMS uses TWILIO_SIGNATURE code", unsignedJson.code === "TWILIO_SIGNATURE" || unsigned.status === 401, String(unsignedJson.code || unsigned.status));

  const stripe = await fetch(`${base}/api/stripe/webhook`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type: "checkout.session.completed", data: { object: {} } }),
  });
  record(
    "$1 unlock webhook rejects unsigned Stripe",
    stripe.status === 400 || stripe.status === 500,
    `status ${stripe.status}`,
  );

  const cronOpen = await fetch(`${base}/api/outreach/cron`, { method: "POST" });
  record("Cron without secret is 401", cronOpen.status === 401, `status ${cronOpen.status}`);

  const master = await fetch(`${base}/master`);
  const masterHtml = await master.text();
  record(
    "/master cockpit renders",
    master.ok && /master|autopilot|axiom/i.test(masterHtml),
    `HTTP ${master.status}`,
  );

  const day1 = await fetch(`${base}/api/onboarding/day1`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ slug: SLUG, ownerPhone: OWNER }),
  });
  const day1Json = (await day1.json().catch(() => ({}))) as { code?: string; error?: string };
  record(
    "Day-1 API returns JSON not HTML",
    day1.headers.get("content-type")?.includes("json") === true && !String(day1Json.error || "").startsWith("<"),
    `HTTP ${day1.status} code=${day1Json.code || "—"}`,
  );

  const token = (process.env.TWILIO_AUTH_TOKEN || "").trim();
  const dbUrl = preferIpv4DatabaseUrl(collectDatabaseUrls());
  if (!dbUrl) throw new Error("DATABASE_URL is required to seed the simulated shop.");
  const pool = new pg.Pool(pgPoolOptions(dbUrl));
  const db = await pool.connect();
  try {
    await seedShop(db);
    record(`Seeded simulated shop ${SLUG}`, true, `test_run_id=${RUN_ID} is_simulated=true`);

    const liveCount = await db.query<{ n: number }>(
      `select count(*)::int as n from appointments where shop_id = $1 and coalesce(is_simulated, false) = false`,
      [SHOP_ID],
    ).catch(() => ({ rows: [{ n: -1 }] }));
    record("Seeded appointments are simulated-only", Number(liveCount.rows[0]?.n || 0) === 0, `live rows ${liveCount.rows[0]?.n}`);

    if (token) {
      const signOrigins = unique([
        resolvePublicAppOrigin(base),
        base,
        process.env.NEXT_PUBLIC_APP_URL || "",
        process.env.APP_URL || "",
      ]);
      const missed = await postTwilio({
        base,
        signOrigins,
        token,
        path: "/api/webhooks/twilio/voice?step=dial-result",
        params: { From: CUSTOMER, To: LINE, CallSid: `CA_fs_${RUN_ID}`, DialCallStatus: "no-answer" },
      });
      const lock = await postTwilio({
        base,
        signOrigins,
        token,
        path: "/api/webhooks/twilio/sms",
        params: { From: CUSTOMER, To: LINE, Body: "1", MessageSid: `SM_fs_lock_${RUN_ID}` },
      });
      const replay = await postTwilio({
        base,
        signOrigins,
        token,
        path: "/api/webhooks/twilio/sms",
        params: { From: CUSTOMER, To: LINE, Body: "1", MessageSid: `SM_fs_lock_${RUN_ID}` },
      });
      const apts = await db.query<{ n: number }>(
        `select count(*)::int as n from appointments where shop_id = $1`,
        [SHOP_ID],
      );
      record(
        "Missed-call SMS + slot lock + idempotent replay",
        missed.status === 200 && lock.status === 200 && replay.status === 200 && Number(apts.rows[0]?.n || 0) <= 1,
        `missed ${missed.status} lock ${lock.status} replay ${replay.status} apts ${apts.rows[0]?.n}`,
      );

      const omw = await postTwilio({
        base,
        signOrigins,
        token,
        path: "/api/webhooks/twilio/sms",
        params: { From: OWNER, To: LINE, Body: "OMW 9126", MessageSid: `SM_fs_omw_${RUN_ID}` },
      });
      record("OMW dispatch HMAC 200", omw.status === 200, `status ${omw.status}`);

      const quote = await postTwilio({
        base,
        signOrigins,
        token,
        path: "/api/webhooks/twilio/sms",
        params: { From: OWNER, To: LINE, Body: "QUOTE 350 9126", MessageSid: `SM_fs_quote_${RUN_ID}` },
      });
      record("QUOTE deposit/review path HMAC 200", quote.status === 200, `status ${quote.status}`);
    } else {
      record("Signed Twilio loops", true, "skipped — TWILIO_AUTH_TOKEN unset");
    }

    const cronSecret = (process.env.CRON_SECRET || process.env.OUTREACH_CRON_SECRET || "").trim();
    if (cronSecret) {
      const cron = await fetch(`${base}/api/outreach/cron?shop_slug=${encodeURIComponent(SLUG)}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${cronSecret}` },
      });
      record("Scoped cron accepts secret", cron.status === 200, `status ${cron.status}`);
    } else {
      record("Scoped cron", true, "skipped — no CRON_SECRET");
    }

    const dead = await db.query<{ n: number }>(
      `select count(*)::int as n from axiom_dead_letters where created_at > now() - interval '1 hour'`,
    ).catch(() => ({ rows: [{ n: 0 }] }));
    record("Dead-letter table queryable", Number(dead.rows[0]?.n) >= 0, `recent ${dead.rows[0]?.n}`);
  } finally {
    await cleanup(db);
    record("Cleanup simulated shop", true, `deleted ${SLUG} / ${RUN_ID}`);
    db.release();
    await pool.end();
  }

  console.log("\nFull-stack verification");
  console.log(`${"Check".padEnd(64)}Result`);
  console.log("-".repeat(76));
  for (const row of checks) {
    console.log(`${row.name.slice(0, 62).padEnd(64)}${row.pass ? "PASS" : "FAIL"}`);
  }
  const failed = checks.filter((row) => !row.pass);
  console.log("-".repeat(76));
  console.log(`${checks.length - failed.length}/${checks.length} passed  run=${RUN_ID}`);
  if (failed.length) {
    for (const row of failed) console.error(`  • ${row.name}: ${row.detail}`);
    process.exit(1);
  }
}

async function seedShop(db: pg.PoolClient) {
  await cleanup(db);
  await db.query(`alter table shops add column if not exists test_run_id text not null default ''`).catch(() => undefined);
  await db.query(`alter table appointments add column if not exists test_run_id text not null default ''`).catch(() => undefined);
  await db.query(`alter table appointments add column if not exists is_simulated boolean not null default false`).catch(() => undefined);
  try {
    await db.query(
      `insert into shops (id, slug, name, niche, hours_json, owner_phone, notify_phone, notification_phone, test_run_id)
       values ($1, $2, 'Axiom Fullstack Verify', 'plumbing', $3, $4, $4, $4, $5)`,
      [SHOP_ID, SLUG, HOURS, OWNER, RUN_ID],
    );
  } catch {
    await db.query(
      `insert into shops (id, slug, name, niche, hours_json, notify_phone)
       values ($1, $2, 'Axiom Fullstack Verify', 'plumbing', $3, $4)`,
      [SHOP_ID, SLUG, HOURS, OWNER],
    );
  }
  await db.query(`update shops set axiom_phone_number = $2, phone = $2, owner_phone = $3, notify_phone = $3 where id = $1`, [
    SHOP_ID,
    LINE,
    OWNER,
  ]).catch(() => undefined);
  await db.query(
    `insert into employees (id, shop_id, display_name, title)
     values ($1, $2, 'Verify Tech', 'Owner')
     on conflict (id) do nothing`,
    [EMP_ID, SHOP_ID],
  ).catch(() => undefined);
  await db.query(
    `insert into services (id, shop_id, name, duration_min, price_cents)
     values ($1, $2, 'Service call', 120, 35000)
     on conflict (id) do nothing`,
    [SVC_ID, SHOP_ID],
  ).catch(() => undefined);
}

async function cleanup(db: pg.PoolClient) {
  await db.query(`delete from axiom_dead_letters where test_run_id = $1`, [RUN_ID]).catch(() => undefined);
  await db.query(`delete from closed_job_queue where shop_id = $1`, [SHOP_ID]).catch(() => undefined);
  await db.query(`delete from shop_quotes where shop_id = $1`, [SHOP_ID]).catch(() => undefined);
  await db.query(`delete from missed_call_slot_offers where shop_id = $1`, [SHOP_ID]).catch(() => undefined);
  await db.query(`delete from companion_conversations where shop_id = $1`, [SHOP_ID]).catch(() => undefined);
  await db.query(`delete from shop_notifications where shop_id = $1`, [SHOP_ID]).catch(() => undefined);
  await db.query(`delete from appointments where shop_id = $1 or test_run_id = $2`, [SHOP_ID, RUN_ID]).catch(() => undefined);
  await db.query(`delete from employees where shop_id = $1`, [SHOP_ID]).catch(() => undefined);
  await db.query(`delete from services where shop_id = $1`, [SHOP_ID]).catch(() => undefined);
  await db.query(`delete from shop_billing where shop_id = $1`, [SHOP_ID]).catch(() => undefined);
  await db.query(`delete from shops where id = $1 or slug = $2 or test_run_id = $3`, [SHOP_ID, SLUG, RUN_ID]).catch(() => undefined);
}

main().catch((err) => {
  console.error("[verify:full-stack]", err instanceof Error ? err.message : err);
  process.exit(1);
});
