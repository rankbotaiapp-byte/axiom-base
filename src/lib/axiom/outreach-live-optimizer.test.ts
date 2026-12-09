import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_RUNTIME_SETTINGS,
  INTERACTION_EVENT_TYPES,
  evaluateLiveModeReadiness,
  interactionFromFunnelEvent,
  interactionFromInboundSms,
  interactionFromTelemetry,
  last10Digits,
  normalizeRuntimeSettings,
  parseInteractionEventType,
  pickTrickleChannel,
  planTrickleSchedule,
  qualifiesForTrickle,
  renderTouch,
  resolveTrickleBatchSize,
  secondsUntil,
  trickleDemoUrl,
  trickleMayCallProviders,
  trickleMayFire,
  trickleRunProgress,
  trickleWindowStatus,
  signTrickleTicket,
  verifyTrickleTicket,
  TRICKLE_TICKET_TTL_MS,
  withTrickleTracking,
} from "./outreach-live-optimizer.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

const lead = (over: Partial<Parameters<typeof qualifiesForTrickle>[0]> = {}) => ({
  leadSlug: "acme-plumbing-medford",
  businessName: "Acme Plumbing",
  phone: "(541) 773-2201",
  email: "",
  niche: "plumbing",
  city: "Medford",
  ...over,
});

test("runtime settings default to simulation, 35/day, 8 minute spacing", () => {
  assert.equal(DEFAULT_RUNTIME_SETTINGS.outreachLiveMode, false);
  assert.equal(DEFAULT_RUNTIME_SETTINGS.dailyTrickleCap, 35);
  assert.equal(DEFAULT_RUNTIME_SETTINGS.trickleIntervalMinutes, 8);
  assert.deepEqual(normalizeRuntimeSettings(null), DEFAULT_RUNTIME_SETTINGS);
  const n = normalizeRuntimeSettings({ outreach_live_mode: "true", daily_trickle_cap: 9999, trickle_interval_minutes: 0 });
  assert.equal(n.outreachLiveMode, false, "only a real boolean true arms live mode");
  assert.equal(n.dailyTrickleCap, 500);
  assert.equal(n.trickleIntervalMinutes, 1);
});

test("arming requires RESEND_API_KEY, NEXT_PUBLIC_APP_URL and OUTREACH_MODE=live", () => {
  const none = evaluateLiveModeReadiness(() => undefined);
  assert.equal(none.ready, false);
  assert.deepEqual(none.missing, ["RESEND_API_KEY", "NEXT_PUBLIC_APP_URL", "OUTREACH_MODE=live"]);
  const envs: Record<string, string> = { RESEND_API_KEY: "x", NEXT_PUBLIC_APP_URL: "https://a.test", OUTREACH_MODE: "simulation" };
  assert.equal(evaluateLiveModeReadiness((k) => envs[k]).ready, false);
  envs.OUTREACH_MODE = "LIVE";
  assert.equal(evaluateLiveModeReadiness((k) => envs[k]).ready, true);
});

test("providers need both keys", () => {
  assert.equal(trickleMayCallProviders({ envModeLive: true, outreachLiveMode: false }), false);
  assert.equal(trickleMayCallProviders({ envModeLive: false, outreachLiveMode: true }), false);
  assert.equal(trickleMayCallProviders({ envModeLive: true, outreachLiveMode: true }), true);
});

test("555 leads never qualify, even with an email", () => {
  assert.equal(qualifiesForTrickle(lead({ email: "owner@acme.com" })), true);
  // Phone-only leads no longer qualify: the trickle is email-only (no SMS without opt-in).
  assert.equal(qualifiesForTrickle(lead()), false);
  assert.equal(qualifiesForTrickle(lead({ phone: "(541) 555-0142", email: "owner@acme.com" })), false);
  assert.equal(qualifiesForTrickle(lead({ phone: "555-123-4567", email: "owner@acme.com" })), false);
  assert.equal(qualifiesForTrickle(lead({ phone: "", email: "owner@acme.com" })), true);
  assert.equal(qualifiesForTrickle(lead({ phone: "", email: "owner@example.com" })), false);
  assert.equal(qualifiesForTrickle(lead({ phone: "", email: "" })), false);
  assert.equal(qualifiesForTrickle(lead({ leadSlug: "" })), false);
});

test("channel is email only: cold leads never get automated SMS", () => {
  assert.equal(pickTrickleChannel({ phone: "5417732201", email: "a@b.co" }), "email");
  assert.equal(pickTrickleChannel({ phone: "5417732201", email: "" }), null);
  assert.equal(pickTrickleChannel({ phone: "123", email: "a@b.co" }), "email");
  assert.equal(pickTrickleChannel({ phone: "", email: "nope" }), null);
});

test("batch size clamps to 1–20 and respects the daily trickle cap", () => {
  assert.equal(resolveTrickleBatchSize({ requested: 10, dailyCap: 100, sentOrQueuedToday: 0 }), 10);
  assert.equal(resolveTrickleBatchSize({ requested: 80, dailyCap: 100, sentOrQueuedToday: 0 }), 20);
  assert.equal(resolveTrickleBatchSize({ requested: 0, dailyCap: 100, sentOrQueuedToday: 0 }), 1);
  assert.equal(resolveTrickleBatchSize({ requested: 25, dailyCap: 35, sentOrQueuedToday: 30 }), 5);
  assert.equal(resolveTrickleBatchSize({ requested: 25, dailyCap: 35, sentOrQueuedToday: 40 }), 0);
});

test("schedule: Touch 1 now then every interval; Touch 2/3 at +3d/+7d", () => {
  const start = new Date("2026-12-01T17:00:00.000Z");
  const plan = planTrickleSchedule(["a", "b", "c"], start, 8);
  assert.equal(plan[0]!.touch1At, start.toISOString());
  assert.equal(plan[1]!.touch1At, "2026-12-01T17:08:00.000Z");
  assert.equal(plan[2]!.touch1At, "2026-12-01T17:16:00.000Z");
  assert.deepEqual(
    plan[1]!.followUps.map((f) => [f.step, f.at]),
    [
      [3, "2026-12-04T17:08:00.000Z"],
      [7, "2026-12-08T17:08:00.000Z"],
    ],
  );
});

test("touch copy carries the opt-out notice and the demo link", () => {
  const url = trickleDemoUrl("https://axiom.test/", { leadSlug: "acme-plumbing-medford" }, "b");
  assert.match(url, /^https:\/\/axiom\.test\/t\/acme-plumbing-medford\?/);
  assert.match(url, /src=trickle/);
  assert.match(url, /v=b/);
  for (const touch of [1, 2, 3] as const) {
    const sms = renderTouch("b", touch, "sms", { businessName: "Acme Plumbing" }, url);
    assert.match(sms.body, /STOP/i, `touch ${touch} sms has STOP`);
    assert.ok(sms.body.includes(url), `touch ${touch} sms has link`);
  }
  const tagged = withTrickleTracking("https://axiom.test/landing?lead=x", "c");
  assert.match(tagged, /lead=x/);
  assert.match(tagged, /src=trickle&v=c/);
});

test("event mapping from providers, inbound SMS, and funnel beacons", () => {
  assert.equal(interactionFromTelemetry("delivered"), "delivered");
  assert.equal(interactionFromTelemetry("opened"), "opened");
  assert.equal(interactionFromTelemetry("clicked"), "clicked_demo");
  assert.equal(interactionFromTelemetry("undelivered"), "bounced");
  assert.equal(interactionFromTelemetry("bounced"), "bounced");
  assert.equal(interactionFromTelemetry("complained"), "unsubscribed");
  assert.equal(interactionFromTelemetry("queued"), null);
  assert.equal(interactionFromInboundSms("STOP"), "unsubscribed");
  assert.equal(interactionFromInboundSms("how much is it?"), "replied");
  assert.equal(interactionFromInboundSms("I am out of office until Tuesday."), null);
  assert.equal(interactionFromFunnelEvent("clicked"), "clicked_demo");
  assert.equal(interactionFromFunnelEvent("help_sim_used"), "called_demo");
  assert.equal(interactionFromFunnelEvent("dwell_ms"), null);
  assert.equal(parseInteractionEventType("UNLOCKED_1_DOLLAR"), "unlocked_1_dollar");
  assert.equal(parseInteractionEventType("nope"), null);
});

test("helpers: last10Digits and countdown", () => {
  assert.equal(last10Digits("+1 (541) 773-2201"), "5417732201");
  assert.equal(last10Digits("773"), "");
  const now = new Date("2026-12-01T17:00:00.000Z");
  assert.equal(secondsUntil("2026-12-01T17:01:30.000Z", now), 90);
  assert.equal(secondsUntil("2026-12-01T16:00:00.000Z", now), 0);
  assert.equal(secondsUntil(null, now), null);
});

test("migration 0121 matches the event vocabulary and is mirrored for Supabase", () => {
  const canonical = readFileSync(join(root, "migrations", "0121_outreach_live_optimizer.sql"), "utf8");
  const mirror = readFileSync(join(root, "supabase", "migrations", "0121_outreach_live_optimizer.sql"), "utf8");
  assert.equal(mirror, canonical);
  for (const type of INTERACTION_EVENT_TYPES) assert.ok(canonical.includes(`'${type}'`), `${type} in check constraint`);
  assert.match(canonical, /outreach_live_mode\s+boolean not null default false/);
  assert.match(canonical, /daily_trickle_cap\s+integer not null default 35/);
  assert.match(canonical, /trickle_interval_minutes\s+integer not null default 8/);
});

test("3-step gate: arming alone never fires; fire stamp must postdate the arm", () => {
  const armed = { envModeLive: true, outreachLiveMode: true, liveArmedAt: "2026-12-01T17:00:00.000Z" };
  assert.equal(trickleMayFire({ ...armed, trickleFiredAt: null }), false, "Step 1 only");
  assert.equal(trickleMayFire({ ...armed, trickleFiredAt: "2026-12-01T17:05:00.000Z" }), true, "Step 3 confirmed");
  assert.equal(trickleMayFire({ ...armed, trickleFiredAt: "2026-12-01T16:00:00.000Z" }), false, "stale fire from a prior arm");
  assert.equal(
    trickleMayFire({ ...armed, outreachLiveMode: false, trickleFiredAt: "2026-12-01T17:05:00.000Z" }),
    false,
    "flipped back to simulation",
  );
  assert.equal(
    trickleMayFire({ ...armed, envModeLive: false, trickleFiredAt: "2026-12-01T17:05:00.000Z" }),
    false,
    "OUTREACH_MODE not live",
  );
  assert.equal(normalizeRuntimeSettings({ trickle_fired_at: new Date("2026-12-01T17:05:00.000Z") }).trickleFiredAt, "2026-12-01T17:05:00.000Z");
});

test("window status: weekday 8 AM–12 PM PT", () => {
  // Tue 2026-12-01 10:00 PST = 18:00Z
  assert.equal(trickleWindowStatus(new Date("2026-12-01T18:00:00.000Z")).open, true);
  // Tue 07:00 PST
  const early = trickleWindowStatus(new Date("2026-12-01T15:00:00.000Z"));
  assert.equal(early.open, false);
  assert.equal(early.reason, "outside_window");
  assert.equal(early.nextOpenAt, "2026-12-01T16:00:00.000Z");
  // Tue 14:00 PST — after morning window
  assert.equal(trickleWindowStatus(new Date("2026-12-01T22:00:00.000Z")).open, false);
  // Sat 2026-12-05 noon PST
  const sat = trickleWindowStatus(new Date("2026-12-05T20:00:00.000Z"));
  assert.equal(sat.reason, "weekend");
  assert.equal(sat.nextOpenAt, "2026-12-07T16:00:00.000Z");
});

test("preflight ticket: signed, short-lived, bound to the arm and settings", () => {
  const now = new Date("2026-12-01T18:00:00.000Z");
  const armedAt = "2026-12-01T17:55:00.000Z";
  const ticket = signTrickleTicket(
    { v: 1, exp: now.getTime() + TRICKLE_TICKET_TTL_MS, size: 30, intervalMinutes: 8, dailyCap: 35, armedAt },
    "k1",
  );
  const expect = { now, armedAt, intervalMinutes: 8, dailyCap: 35 };
  const ok = verifyTrickleTicket(ticket, "k1", expect);
  assert.equal(ok.ok, true);
  assert.equal(ok.ok && ok.ticket.size, 30);
  const reason = (r: ReturnType<typeof verifyTrickleTicket>) => (r.ok ? "ok" : r.reason);
  assert.equal(reason(verifyTrickleTicket(undefined, "k1", expect)), "missing");
  assert.equal(reason(verifyTrickleTicket(ticket, "k2", expect)), "bad_signature");
  const [payload, mac] = ticket.split(".");
  const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(payload!, "base64url").toString()), size: 50 })).toString("base64url");
  assert.equal(reason(verifyTrickleTicket(`${forged}.${mac}`, "k1", expect)), "bad_signature");
  assert.equal(reason(verifyTrickleTicket(ticket, "k1", { ...expect, now: new Date(now.getTime() + TRICKLE_TICKET_TTL_MS + 1) })), "expired");
  assert.equal(reason(verifyTrickleTicket(ticket, "k1", { ...expect, armedAt: "2026-12-01T17:59:00.000Z" })), "rearmed");
  assert.equal(reason(verifyTrickleTicket(ticket, "k1", { ...expect, armedAt: null })), "rearmed");
  assert.equal(reason(verifyTrickleTicket(ticket, "k1", { ...expect, intervalMinutes: 5 })), "settings_changed");
});

test("migration 0122 adds the fire stamp and is mirrored for Supabase", () => {
  const canonical = readFileSync(join(root, "migrations", "0122_trickle_fire_confirm.sql"), "utf8");
  const mirror = readFileSync(join(root, "supabase", "migrations", "0122_trickle_fire_confirm.sql"), "utf8");
  assert.equal(mirror, canonical);
  assert.match(canonical, /add column if not exists trickle_fired_at timestamptz/);
  // Must target 0121's table and fail loudly if 0121 was never applied (no silent no-op).
  assert.match(canonical, /^alter table platform_runtime_settings$/m);
  assert.doesNotMatch(canonical, /alter table if exists/i);
  assert.doesNotMatch(canonical, /alter table\s+(if exists\s+)?autopilot_runtime/i);
});

test("run progress is derived from the fire stamp, so a reload mid-drip keeps the bar", () => {
  const firedAt = "2026-12-01T17:00:00.000Z";
  assert.equal(trickleRunProgress({ firedAt: null, pending: 12, releasedSinceFire: 3 }), null, "no stamp → no bar");
  assert.equal(trickleRunProgress({ firedAt: "garbage", pending: 12, releasedSinceFire: 3 }), null);
  // Fresh page load 3 sends into a 30-lead run: same numbers the fire response showed.
  const mid = trickleRunProgress({ firedAt, pending: 27, releasedSinceFire: 3 });
  assert.deepEqual(mid, { firedAt, total: 30, released: 3, pct: 10, done: false });
  const done = trickleRunProgress({ firedAt, pending: 0, releasedSinceFire: 30 });
  assert.equal(done?.done, true, "empty queue still reads Drip complete");
  assert.equal(done?.pct, 100);
  assert.equal(trickleRunProgress({ firedAt, pending: 0, releasedSinceFire: 0 })?.pct, 100);
  assert.equal(trickleRunProgress({ firedAt, pending: -4, releasedSinceFire: Number.NaN })?.total, 0, "bad counts clamp");
});

const serverSrc = () => readFileSync(join(root, "src", "lib", "axiom", "outreach-live-optimizer.server.ts"), "utf8");
const fnBody = (src: string, name: string) => {
  const start = src.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} exists`);
  const next = src.indexOf("\nexport ", start + 1);
  const nextLocal = src.indexOf("\nasync function ", start + 1);
  const ends = [next, nextLocal].filter((i) => i > 0);
  return src.slice(start, ends.length ? Math.min(...ends) : undefined);
};

test("LIVE TO FIRE: enqueue, stamp, and resume commit together behind the settings-row lock", () => {
  const src = serverSrc();
  assert.match(fnBody(src, "lockRuntimeSettings"), /for update/i);
  const fire = fnBody(src, "fireTrickleBatch");
  // The 0122 guard still runs before anything is written.
  assert.ok(fire.indexOf("fireStampColumnReady") < fire.indexOf("withTransaction"), "0122 guard precedes the tx");
  const tx = fire.slice(fire.indexOf("withTransaction"));
  const at = (needle: string) => {
    const i = tx.indexOf(needle);
    assert.ok(i >= 0, `fire tx contains ${needle}`);
    return i;
  };
  // Lock + re-verify live/arm → enqueue → stamp (must hit a row) → resume follow-ups.
  assert.ok(at("lockRuntimeSettings(tx") < at("enqueueTrickleBatch(tx"));
  assert.ok(at("!locked.outreachLiveMode") < at("enqueueTrickleBatch(tx"), "disarm that won the lock fails closed");
  assert.ok(at("locked.liveArmedAt !== settings.liveArmedAt") < at("enqueueTrickleBatch(tx"), "re-arm fails closed");
  assert.ok(at("enqueueTrickleBatch(tx") < at("trickle_fired_at = now()"));
  assert.match(tx, /trickle_fired_at = now\(\)[\s\S]*?returning id[\s\S]*?if \(!stamped\[0\]\)/, "unstamped batch rolls back");
  assert.ok(at("if (!stamped[0])") < at("set status = 'active'"), "follow-ups resume only after a stamp");
  // No swallowed errors inside the tx (a swallowed failure would abort it silently).
  const txBody = tx.slice(0, tx.indexOf("} catch (err)"));
  assert.doesNotMatch(txBody, /\.catch\(/);
  // Leftover rows are revalidated before an explicit re-fire releases them.
  assert.match(txBody, /Stale: lead claimed or inactive/);
});

test("enqueue runs on the tx client with per-lead savepoints", () => {
  const enqueue = fnBody(serverSrc(), "enqueueTrickleBatch");
  assert.doesNotMatch(enqueue, /getSql\(|readTrickleStatus\(/, "no second connection inside the tx (PGLite deadlock)");
  assert.match(enqueue, /savepoint trickle_lead/);
  assert.match(enqueue, /rollback to savepoint trickle_lead/);
  assert.ok(enqueue.indexOf("release savepoint trickle_lead") < enqueue.indexOf("queued += 1"), "count only whole leads");
});

test("disarm serializes against fire and parks follow-ups in the same transaction", () => {
  const src = serverSrc();
  const mode = fnBody(src, "setOutreachLiveMode");
  assert.match(mode, /withTransaction\(async \(tx\)/);
  assert.match(mode, /lockRuntimeSettings\(tx, stampReady\)/);
  const write = fnBody(src, "writeModeSettings");
  assert.match(write, /trickle_fired_at = null/);
  assert.match(write, /status = 'paused', stopped_reason = 'live_mode_off'/);
  assert.doesNotMatch(write, /\.catch\(/, "pause failures roll the disarm back instead of half-applying");
});

test("scheduler never releases trickle rows outside the fire gate", () => {
  const sched = readFileSync(join(root, "src", "lib", "axiom", "outreach-scheduler.server.ts"), "utf8");
  // Pre-0121 degraded select excludes trickle campaigns entirely.
  assert.match(sched, /Pre-0121 snapshot[\s\S]*?campaign_id not like \$\{trickleLike\}/);
  // Per-row re-check so a mid-tick disarm stops the next trickle send.
  assert.match(sched, /if \(isTrickle && !\(await trickleLiveArmed\(db\)/);
});

test("desk progress bar reads the server run, not client-only fire state", () => {
  const ui = readFileSync(join(root, "src", "components", "master", "LiveOutreachOptimizer.tsx"), "utf8");
  assert.doesNotMatch(ui, /fireRun|setFireRun/);
  assert.match(ui, /trickle\?\.run/);
  assert.match(ui, /role="progressbar"/);
  assert.match(ui, /Drip complete/);
  // Visual + sequence guarantees.
  for (const token of ["#050507", "#00ffcc", "#FFE500", "#39ff88", "Trickle loaded", "Flip to Live", "Load Trickle", "LIVE TO FIRE"]) {
    assert.ok(ui.includes(token), `${token} preserved`);
  }
});
