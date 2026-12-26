import { getSql } from "@/lib/db";
import { readAutopilotSwitches, writeAutopilotSwitches } from "@/lib/axiom/autopilot-switches.server";
import {
  assertUnlockZernioForFundedAllowed,
  type CopilotPermissionActionId,
  type MasterCopilotStateInput,
  type MasterCopilotTenantCounts,
} from "@/lib/axiom/master-copilot.ts";
import { DEFAULT_PLATFORM_GUARDRAILS, evaluateZernioProfileConnect, evaluateZernioPublish } from "@/lib/zernio-guards";
import { fetchPlatformGuardrails, writePlatformGuardrails } from "@/lib/axiom/tenant-social-billing.server";

function supabaseService(): { url: string; key: string } | null {
  const url = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim().replace(/\/$/, "");
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY || "").trim();
  if (!url || !key) return null;
  return { url, key };
}

function headers(key: string): HeadersInit {
  return { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json" };
}

async function countTenantsBySocialStatus(): Promise<MasterCopilotTenantCounts> {
  const supabase = supabaseService();
  if (!supabase) {
    return { trial_locked: 0, funded: 0, past_due: 0, paused: 0 };
  }
  const statuses = ["trial_locked", "funded", "past_due", "paused"] as const;
  const counts: MasterCopilotTenantCounts = { trial_locked: 0, funded: 0, past_due: 0, paused: 0 };
  await Promise.all(
    statuses.map(async (status) => {
      const res = await fetch(
        `${supabase.url}/rest/v1/tenants?social_billing_status=eq.${status}&select=slug`,
        { headers: { ...headers(supabase.key), prefer: "count=exact" }, cache: "no-store" },
      ).catch(() => null);
      if (!res?.ok) return;
      const range = res.headers.get("content-range");
      const match = range ? /\/(\d+)$/.exec(range) : null;
      counts[status] = match ? Number(match[1]) : 0;
    }),
  );
  return counts;
}

/** Hours since earliest funded tenant while Zernio social path still needs operator ON. */
async function oldestUnservedFundedHours(
  guardrails: { allowNewZernioProfiles: boolean; allowOutboundSocialPublish: boolean },
): Promise<number> {
  if (guardrails.allowNewZernioProfiles && guardrails.allowOutboundSocialPublish) return 0;
  const supabase = supabaseService();
  if (!supabase) return 0;
  const res = await fetch(
    `${supabase.url}/rest/v1/tenants?social_billing_status=eq.funded&select=activated_at,created_at,updated_at&order=activated_at.asc.nullslast&limit=1`,
    { headers: headers(supabase.key), cache: "no-store" },
  ).catch(() => null);
  if (!res?.ok) return 0;
  const rows = (await res.json()) as Array<{ activated_at?: string; created_at?: string; updated_at?: string }>;
  const row = rows[0];
  if (!row) return 0;
  const iso = row.activated_at || row.updated_at || row.created_at;
  if (!iso) return 0;
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms) || ms < 0) return 0;
  return ms / (1000 * 60 * 60);
}

async function pendingActionQueueCount(): Promise<number> {
  try {
    const sql = await getSql();
    const rows = await sql<{ n: number }>`
      select count(*)::int as n from shop_social_posts where status = ${"pending_approval"}
    `;
    return rows[0]?.n ?? 0;
  } catch {
    return 0;
  }
}

export async function fetchTwilioBalanceUsd(signal?: AbortSignal): Promise<number | null> {
  const sid = (process.env.TWILIO_ACCOUNT_SID || "").trim();
  const token = (process.env.TWILIO_AUTH_TOKEN || "").trim();
  if (!sid || !token) return null;
  const auth = Buffer.from(`${sid}:${token}`).toString("base64");
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Balance.json`, {
    headers: { authorization: `Basic ${auth}` },
    cache: "no-store",
    signal,
  }).catch(() => null);
  if (!res?.ok) return null;
  const body = (await res.json()) as { balance?: string; currency?: string };
  if (body.balance == null || !String(body.balance).trim()) return null;
  const bal = Number(body.balance);
  if (!Number.isFinite(bal)) return null;
  if ((body.currency || "USD").toUpperCase() !== "USD") return null;
  return bal;
}

function envConfigured(key: string): boolean {
  if (key === "SUPABASE_URL") {
    return Boolean((process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim());
  }
  return Boolean((process.env[key] || "").trim());
}

async function loadVendorRunwayPriority(): Promise<MasterCopilotStateInput["vendorRunwayPriority"]> {
  try {
    const { readVendorRunway } = await import("@/lib/axiom/master-treasury.server");
    const { pickVendorCopilotPriority } = await import("@/lib/axiom/master-vendor-runway");
    const payload = await readVendorRunway(new Request("http://localhost/master"));
    const rows = payload.vendors
      .filter((vendor) => vendor.status !== "green")
      .map((vendor) => {
        const balance =
          vendor.liveBalanceUsd != null && Number.isFinite(vendor.liveBalanceUsd)
            ? vendor.liveBalanceUsd
            : vendor.trackedCreditUsd;
        return {
          vendorId: vendor.vendorId,
          label: vendor.label,
          status: vendor.status,
          recommendedTopUpUsd: vendor.recommendedTopUpUsd,
          why: `${vendor.label} is ${vendor.statusLabel} — about $${balance.toFixed(2)} on hand vs $${vendor.monthlyMinimumUsd.toFixed(0)} minimum.`,
        };
      });
    return pickVendorCopilotPriority(rows);
  } catch {
    return null;
  }
}

export async function loadMasterCopilotState(isSessionAttached: boolean): Promise<MasterCopilotStateInput> {
  const guardrails = await fetchPlatformGuardrails();
  const [switchesPack, tenantCounts, oldestHours, pending, twilioBalanceUsd, vendorRunwayPriority] = await Promise.all([
    readAutopilotSwitches(),
    countTenantsBySocialStatus(),
    oldestUnservedFundedHours(guardrails),
    pendingActionQueueCount(),
    fetchTwilioBalanceUsd(),
    loadVendorRunwayPriority(),
  ]);
  const { switches } = switchesPack;

  return {
    isSessionAttached,
    guardrails: {
      allow_new_zernio_profiles: guardrails.allowNewZernioProfiles,
      allow_outbound_social_publish: guardrails.allowOutboundSocialPublish,
      max_funded_social_tenants: guardrails.maxFundedSocialTenants,
    },
    autopilotControls: { ...switches },
    tenantCounts,
    oldestUnservedFundedHours: oldestHours,
    pendingActionQueueCount: pending,
    twilioBalanceUsd,
    vendorRunwayPriority,
  };
}

export async function executeCopilotPermissionAction(
  actionId: CopilotPermissionActionId,
): Promise<{ message: string; guardrails: typeof DEFAULT_PLATFORM_GUARDRAILS; switches: Awaited<ReturnType<typeof readAutopilotSwitches>>["switches"]; at: string }> {
  const at = new Date().toISOString();
  if (actionId === "lock_zernio_for_trials") {
    const guardrails = await writePlatformGuardrails({
      allowNewZernioProfiles: false,
      allowOutboundSocialPublish: false,
    });
    const { switches } = await readAutopilotSwitches();
    return {
      message: "Zernio profile creation and outbound publish are OFF — trial margin protected.",
      guardrails,
      switches,
      at,
    };
  }

  if (actionId === "unlock_zernio_for_funded") {
    const counts = await countTenantsBySocialStatus();
    assertUnlockZernioForFundedAllowed(counts.funded);
    const guardrails = await writePlatformGuardrails({
      allowNewZernioProfiles: true,
      allowOutboundSocialPublish: true,
    });
    const { switches } = await readAutopilotSwitches();
    return {
      message: `Zernio switches ON for ${counts.funded} funded tenant(s).`,
      guardrails,
      switches,
      at,
    };
  }

  if (actionId === "bump_funded_tenant_cap") {
    const current = await fetchPlatformGuardrails();
    const next = Math.min(100, current.maxFundedSocialTenants + 5);
    const guardrails = await writePlatformGuardrails({ maxFundedSocialTenants: next });
    const { switches } = await readAutopilotSwitches();
    return {
      message: `Funded social tenant cap raised to ${next}.`,
      guardrails,
      switches,
      at,
    };
  }

  if (actionId === "pause_non_essential_autopilot") {
    const { switches } = await writeAutopilotSwitches({ axiom_brand_autopilot: false });
    const guardrails = await fetchPlatformGuardrails();
    return {
      message: "Axiom brand Autopilot paused — concierge + emergency photo triage remain active.",
      guardrails,
      switches,
      at,
    };
  }

  const error = new Error("Unknown copilot action.");
  (error as Error & { status: number }).status = 400;
  throw error;
}

export type VerifyLiveCheck = {
  id: string;
  label: string;
  status: "pass" | "warn" | "fail";
  detail: string;
  fixActionId?: CopilotPermissionActionId;
};

export async function runMasterVerifyLive(): Promise<{
  ranAt: string;
  overallStatus: "pass" | "warn" | "fail";
  checks: VerifyLiveCheck[];
}> {
  const ranAt = new Date().toISOString();
  const checks: VerifyLiveCheck[] = [];

  const supabase = supabaseService();
  let guardrailsOk = false;
  let autopilotOk = false;
  let tenantColOk = false;
  if (supabase) {
    const [g, a, t] = await Promise.all([
      fetch(`${supabase.url}/rest/v1/platform_guardrails?id=eq.1&select=id&limit=1`, { headers: headers(supabase.key) }),
      fetch(`${supabase.url}/rest/v1/autopilot_controls?id=eq.global&select=id&limit=1`, { headers: headers(supabase.key) }),
      fetch(
        `${supabase.url}/rest/v1/tenants?select=social_billing_status&limit=1`,
        { headers: headers(supabase.key) },
      ),
    ]);
    guardrailsOk = g.ok;
    autopilotOk = a.ok;
    tenantColOk = t.ok;
  }
  checks.push({
    id: "db_guardrails_schema",
    label: "DB guardrails + controls schema",
    status: guardrailsOk && autopilotOk && tenantColOk ? "pass" : "fail",
    detail:
      guardrailsOk && autopilotOk && tenantColOk
        ? "platform_guardrails, autopilot_controls, and tenants.social_billing_status respond."
        : "Supabase schema probe failed — confirm migration 0128 and service role.",
  });

  const counts = await countTenantsBySocialStatus();
  const guardrails = await fetchPlatformGuardrails();
  const trialLeak =
    counts.funded === 0 && (guardrails.allowNewZernioProfiles || guardrails.allowOutboundSocialPublish);
  checks.push({
    id: "trial_margin_lock",
    label: "$1 trial margin lock",
    status: trialLeak ? "fail" : "pass",
    detail: trialLeak
      ? "Funded count is 0 but a Zernio switch is ON."
      : "Trial-only fleet keeps Zernio OFF unless funded tenants exist.",
    fixActionId: trialLeak ? "lock_zernio_for_trials" : undefined,
  });

  const trialTenant = {
    slug: "verify-trial",
    socialAutopilotEnabled: false,
    socialBillingStatus: "trial_locked" as const,
    zernioProfileIds: [] as string[],
    socialMaxProfiles: 3,
    socialMonthlyPostQuota: 16,
    socialPostsUsedThisCycle: 0,
  };
  const fundedTenant = { ...trialTenant, socialBillingStatus: "funded" as const, socialAutopilotEnabled: true };
  const grOn = {
    allowNewZernioProfiles: true,
    allowOutboundSocialPublish: true,
    maxFundedSocialTenants: 5,
  };
  const connectTrialBlocked = evaluateZernioProfileConnect({
    tenant: trialTenant,
    guardrails: grOn,
    fundedTenantCount: 1,
  }).allow;
  const publishTrialBlocked = evaluateZernioPublish({
    tenant: trialTenant,
    guardrails: grOn,
    profileId: "p1",
  }).allow;
  const publishFundedOk = evaluateZernioPublish({
    tenant: { ...fundedTenant, zernioProfileIds: ["p1"] },
    guardrails: grOn,
    profileId: "p1",
  }).allow;
  const logicOk = !connectTrialBlocked && !publishTrialBlocked && publishFundedOk;
  checks.push({
    id: "zernio_guard_logic",
    label: "Zernio guard logic (unit)",
    status: logicOk ? "pass" : "fail",
    detail: logicOk
      ? "trial_locked blocked; funded allowed when master toggles ON."
      : "zernio-guards regression — inspect evaluateZernio* helpers.",
  });

  const envKeys = [
    "ZERNIO_API_KEY",
    "SUPABASE_URL",
    "SUPABASE_SERVICE_ROLE_KEY",
    "STRIPE_SECRET_KEY",
    "STRIPE_WEBHOOK_SECRET",
    "TWILIO_AUTH_TOKEN",
  ] as const;
  const missing = envKeys.filter((k) => !envConfigured(k));
  const envOk = missing.length === 0;
  checks.push({
    id: "env_secrets_present",
    label: "Production secrets present",
    status: envOk ? "pass" : "warn",
    detail: envOk ? "Required env keys are set (values not exposed)." : `Missing: ${missing.join(", ")}`,
  });

  const bal = await fetchTwilioBalanceUsd();
  let twilioStatus: VerifyLiveCheck["status"] = "warn";
  let twilioDetail = "Twilio balance unavailable — check credentials or network.";
  if (typeof bal === "number") {
    if (bal >= 25) {
      twilioStatus = "pass";
      twilioDetail = `Twilio balance $${bal.toFixed(2)} USD.`;
    } else {
      twilioStatus = bal < 10 ? "fail" : "warn";
      twilioDetail = `Twilio balance $${bal.toFixed(2)} USD (below $25 runway).`;
    }
  }
  checks.push({
    id: "twilio_runway_check",
    label: "Twilio runway",
    status: twilioStatus,
    detail: twilioDetail,
    fixActionId: twilioStatus !== "pass" ? "pause_non_essential_autopilot" : undefined,
  });

  let outreachOk = false;
  if (supabase) {
    const res = await fetch(
      `${supabase.url}/rest/v1/preloaded_leads?select=hero_status,outreach_status&limit=1`,
      { headers: headers(supabase.key) },
    );
    outreachOk = res.ok;
  }
  checks.push({
    id: "outreach_suppression_ready",
    label: "Lead hero / outreach columns",
    status: outreachOk ? "pass" : "warn",
    detail: outreachOk
      ? "preloaded_leads hero_status + outreach_status query cleanly."
      : "preloaded_leads columns missing or Supabase unreachable.",
  });

  const overallStatus = checks.some((c) => c.status === "fail")
    ? "fail"
    : checks.some((c) => c.status === "warn")
      ? "warn"
      : "pass";

  return { ranAt, overallStatus, checks };
}