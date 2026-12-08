import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  MASTER_COPILOT_CHIPS,
  clampBriefingHours,
  clampErrorLimit,
  formatFactsBriefing,
  isCopilotActionId,
  parseCopilotIntent,
  proposeCopilotAction,
  redactSecrets,
  rootCauseForFailedPost,
  rootCauseForTwilio,
  assertUnlockZernioForFundedAllowed,
  evaluateMasterCopilotQueue,
  type MasterCopilotStateInput,
} from "./master-copilot.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");

test("chips, hours clamp, and intent routing stay deterministic", () => {
  assert.deepEqual(
    MASTER_COPILOT_CHIPS.map((row) => row.prompt),
    ["Morning Briefing", "Outreach & Lead Pulse", "Watchdog & Errors", "$1 → $150 Conversions"],
  );
  assert.equal(clampBriefingHours(0), 1);
  assert.equal(clampBriefingHours(24), 24);
  assert.equal(clampBriefingHours(999), 168);
  assert.equal(clampErrorLimit(3), 3);
  assert.equal(parseCopilotIntent("Morning Briefing").kind, "briefing");
  assert.equal(parseCopilotIntent("Outreach & Lead Pulse").kind, "briefing");
  const conv = parseCopilotIntent("$1 → $150 Conversions");
  assert.equal(conv.kind, "briefing");
  if (conv.kind === "briefing") assert.equal(conv.focus, "conversions");
  const errors = parseCopilotIntent("Watchdog & Errors");
  assert.equal(errors.kind, "errors");
  const tenant = parseCopilotIntent("Inspect Accurate Plumbing");
  assert.equal(tenant.kind, "tenant");
  if (tenant.kind === "tenant") assert.match(tenant.query, /Accurate Plumbing/i);
});

test("redaction never returns tokens and root-causes stay actionable", () => {
  const hidden = redactSecrets({
    access_token: "EAABsecret",
    note: "Bearer abcdef.token postgres://u:p@host/db sk_live_1234567890",
  }) as { access_token: string; note: string };
  assert.equal(hidden.access_token, "[redacted]");
  assert.equal(hidden.note.includes("sk_live"), false);
  assert.equal(hidden.note.includes("postgres://"), false);
  assert.match(rootCauseForFailedPost("OAuthException error code 190"), /reconnect/i);
  assert.match(rootCauseForFailedPost("ETIMEDOUT"), /retry/i);
  assert.match(rootCauseForTwilio("30007"), /30007/);
  assert.match(rootCauseForTwilio("30034"), /10DLC/);
  assert.equal(isCopilotActionId("run_watchdog_sweep"), true);
  assert.equal(isCopilotActionId("drop_table"), false);
  const sweep = proposeCopilotAction("Please run a watchdog sweep");
  assert.equal(sweep?.id, "run_watchdog_sweep");
  assert.equal(proposeCopilotAction("Morning Briefing"), null);
  assert.match(formatFactsBriefing("Morning briefing", { shops: { active: 2 } }), /active/);
});

test("copilot server is read-only diagnostics plus confirmed writes only", () => {
  const server = readFileSync(join(root, "src/lib/axiom/master-copilot.server.ts"), "utf8");
  assert.match(server, /export async function getExecutiveBriefing/);
  assert.match(server, /export async function inspectTenantHealth/);
  assert.match(server, /export async function diagnoseSystemErrors/);
  assert.match(server, /assertAutopilotDesk/);
  assert.match(server, /generateText/);
  assert.match(server, /grok-4.5/);
  assert.match(server, /getExecutiveBriefing:/);
  assert.match(server, /inspectTenantHealth:/);
  assert.match(server, /diagnoseSystemErrors:/);
  assert.match(server, /jsonSchema/);
  assert.match(server, /body\.confirmed === true/);
  assert.match(server, /runWatchdogSweep/);
  assert.match(server, /publishSocialPostForShop/);
  assert.match(server, /redactSecrets/);
  assert.doesNotMatch(server, /select [^;]*access_token/);
  assert.match(server, /shop_id = \$\{shop\.id\}/);
  const route = readFileSync(join(root, "src/app/api/master/copilot/route.ts"), "utf8");
  assert.match(route, /handleMasterCopilot/);
  const ui = readFileSync(join(root, "src/components/master/MasterCommandConsole.tsx"), "utf8");
  assert.match(ui, /MASTER_COPILOT_CHIPS/);
  assert.match(ui, /Confirm:/);
  assert.match(ui, /#050507/);
  assert.match(ui, /#00ffcc/);
  assert.match(ui, /#FFE500/);
  const dash = readFileSync(join(root, "src/components/master/MasterAdminDashboard.tsx"), "utf8");
  assert.match(dash, /MasterCommandConsole/);
});

function baseCopilotState(overrides: Partial<MasterCopilotStateInput> = {}): MasterCopilotStateInput {
  return {
    isSessionAttached: true,
    guardrails: {
      allow_new_zernio_profiles: false,
      allow_outbound_social_publish: false,
      max_funded_social_tenants: 5,
    },
    autopilotControls: {
      axiom_brand_autopilot: true,
      collage_auto_crop: true,
      concierge_widget: true,
      exit_intent_checkin: true,
      emergency_photo_triage: true,
    },
    tenantCounts: { trial_locked: 3, funded: 0, past_due: 0, paused: 0 },
    oldestUnservedFundedHours: 0,
    pendingActionQueueCount: 0,
    twilioBalanceUsd: 50,
    ...overrides,
  };
}

test("trial margin leak → urgent lock_zernio_for_trials", () => {
  const queue = evaluateMasterCopilotQueue(
    baseCopilotState({
      guardrails: {
        allow_new_zernio_profiles: true,
        allow_outbound_social_publish: false,
        max_funded_social_tenants: 5,
      },
    }),
  );
  const leak = queue.find((row) => row.id === "rule_b_trial_leak");
  assert.equal(leak?.severity, "urgent_permission");
  assert.equal(leak?.actionId, "lock_zernio_for_trials");
});

test("funded unlock escalates after 2h unserved", () => {
  const mild = evaluateMasterCopilotQueue(
    baseCopilotState({
      tenantCounts: { trial_locked: 0, funded: 1, past_due: 0, paused: 0 },
      oldestUnservedFundedHours: 1,
    }),
  );
  const waitMild = mild.find((row) => row.id === "rule_c_funded_wait");
  assert.equal(waitMild?.severity, "action_needed");
  assert.equal(waitMild?.actionId, "unlock_zernio_for_funded");

  const urgent = evaluateMasterCopilotQueue(
    baseCopilotState({
      tenantCounts: { trial_locked: 0, funded: 1, past_due: 0, paused: 0 },
      oldestUnservedFundedHours: 2,
    }),
  );
  const waitUrgent = urgent.find((row) => row.id === "rule_c_funded_wait");
  assert.equal(waitUrgent?.severity, "urgent_permission");
});

test("assertUnlockZernioForFundedAllowed rejects zero funded tenants", () => {
  assert.throws(
    () => assertUnlockZernioForFundedAllowed(0),
    (err: unknown) => {
      assert.ok(err instanceof Error);
      assert.equal((err as Error & { status?: number }).status, 409);
      return true;
    },
  );
});

test("low Twilio balance warns below $25 and escalates below $10", () => {
  const warn = evaluateMasterCopilotQueue(baseCopilotState({ twilioBalanceUsd: 20 }));
  const rowWarn = warn.find((row) => row.id === "rule_e_twilio");
  assert.equal(rowWarn?.severity, "action_needed");

  const urgent = evaluateMasterCopilotQueue(baseCopilotState({ twilioBalanceUsd: 8 }));
  const rowUrgent = urgent.find((row) => row.id === "rule_e_twilio");
  assert.equal(rowUrgent?.severity, "urgent_permission");
});

test("vendor runway red promotes Spotlight & Pay copilot card", () => {
  const queue = evaluateMasterCopilotQueue(
    baseCopilotState({
      vendorRunwayPriority: {
        vendorId: "twilio",
        label: "Twilio",
        status: "red",
        recommendedTopUpUsd: 50,
        why: "Twilio is PAY NOW",
      },
    }),
  );
  const vendor = queue.find((row) => row.id === "rule_vendor_twilio");
  assert.equal(vendor?.title, "Vendor Payment / Top-Up Needed");
  assert.equal(vendor?.spotlightPayLabel, "Spotlight & Pay");
  assert.equal(vendor?.severity, "urgent_permission");
});

test("healthy all-clear when guardrails match billing", () => {
  const queue = evaluateMasterCopilotQueue(
    baseCopilotState({
      tenantCounts: { trial_locked: 2, funded: 1, past_due: 0, paused: 0 },
      guardrails: {
        allow_new_zernio_profiles: true,
        allow_outbound_social_publish: true,
        max_funded_social_tenants: 5,
      },
    }),
  );
  assert.equal(queue.length, 1);
  assert.equal(queue[0]?.severity, "healthy");
  assert.equal(queue[0]?.id, "rule_g_healthy");
});
