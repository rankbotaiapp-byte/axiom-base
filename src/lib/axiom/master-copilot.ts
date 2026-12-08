/**
 * Master command console — pure routing, redaction, and briefing copy.
 * Database I/O lives in master-copilot.server.ts.
 */

export const MASTER_COPILOT_CHIPS = [
  { id: "morning", label: "Morning Briefing", prompt: "Morning Briefing" },
  { id: "outreach", label: "Outreach & Lead Pulse", prompt: "Outreach & Lead Pulse" },
  { id: "watchdog", label: "Watchdog & Errors", prompt: "Watchdog & Errors" },
  { id: "conversions", label: "$1 → $150 Conversions", prompt: "$1 → $150 Conversions" },
] as const;

export type MasterCopilotChipId = (typeof MASTER_COPILOT_CHIPS)[number]["id"];

export const COPILOT_ACTIONS = ["run_watchdog_sweep", "retry_failed_post"] as const;
export type CopilotActionId = (typeof COPILOT_ACTIONS)[number];

export type CopilotIntent =
  | { kind: "briefing"; hours: number; focus: "full" | "outreach" | "conversions" }
  | { kind: "errors"; subsystem: string; limit: number }
  | { kind: "tenant"; query: string };

export type ProposedCopilotAction = {
  id: CopilotActionId;
  label: string;
  payload: Record<string, string>;
};

const SECRET_RE =
  /sk_(live|test)_[A-Za-z0-9]+|rk_(live|test)_[A-Za-z0-9]+|whsec_[A-Za-z0-9]+|Bearer\s+\S+|postgres:\/\/\S+|mongodb(\+srv)?:\/\/\S+|xai-[A-Za-z0-9_-]+|AIza[^\s"'\\]+|access_token["']?\s*[:=]\s*["']?[^\s"'\\]+|refresh_token["']?\s*[:=]\s*["']?[^\s"'\\]+/gi;

export function clampBriefingHours(raw: unknown): number {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n)) return 24;
  return Math.min(168, Math.max(1, Math.round(n)));
}

export function clampErrorLimit(raw: unknown): number {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n)) return 12;
  return Math.min(40, Math.max(1, Math.round(n)));
}

export function isCopilotActionId(value: string): value is CopilotActionId {
  return (COPILOT_ACTIONS as readonly string[]).includes(value);
}

export function redactSecrets(input: unknown): unknown {
  if (typeof input === "string") {
    return input.replace(SECRET_RE, "[redacted]");
  }
  if (Array.isArray(input)) return input.map((item) => redactSecrets(item));
  if (input && typeof input === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
      if (/token|secret|password|api[_-]?key|authorization|access_token|refresh_token/i.test(key)) {
        out[key] = value ? "[redacted]" : "";
        continue;
      }
      out[key] = redactSecrets(value);
    }
    return out;
  }
  return input;
}

export function parseCopilotIntent(question: string): CopilotIntent {
  const text = question.trim();
  const hoursMatch = /(\d+)\s*-?\s*hour/i.exec(text);
  const hours = clampBriefingHours(hoursMatch?.[1] ?? 24);
  if (/watchdog|error|carrier|30007|30034|failed post|dead.?letter|held review/i.test(text)) {
    const subsystem = /twilio|sms|voice/i.test(text)
      ? "twilio"
      : /social|gbp|oauth|facebook|instagram/i.test(text)
        ? "social"
        : /stripe|billing/i.test(text)
          ? "stripe"
          : "all";
    return { kind: "errors", subsystem, limit: 12 };
  }
  if (/\$1|150|conversion|mrr|unlock/i.test(text) && !/tenant|shop|slug/i.test(text)) {
    return { kind: "briefing", hours, focus: "conversions" };
  }
  if (/outreach|lead pulse|sms|reply/i.test(text) && !/inspect|diagnose|tenant/i.test(text)) {
    return { kind: "briefing", hours, focus: "outreach" };
  }
  const tenantHint =
    /(?:inspect|diagnose|health|status|look up|lookup)\s+(?:tenant\s+)?["']?([a-z0-9][a-z0-9- ]{1,80})/i.exec(text) ||
    /(?:for|shop|tenant)\s+([a-z0-9][a-z0-9-]{2,80})/i.exec(text);
  if (tenantHint?.[1] && !/briefing|pulse|conversion|watchdog/i.test(tenantHint[1])) {
    return { kind: "tenant", query: tenantHint[1].trim() };
  }
  if (/morning|briefing|today|last \d/i.test(text) || !text) {
    return { kind: "briefing", hours, focus: "full" };
  }
  if (text.length <= 80 && !/\?/.test(text) && /[a-z]/i.test(text)) {
    return { kind: "tenant", query: text };
  }
  return { kind: "briefing", hours, focus: "full" };
}

export function rootCauseForFailedPost(lastError: string): string {
  const msg = lastError || "";
  if (/revoked|invalid_grant|#190|OAuthException|needs_reauth/i.test(msg)) {
    return "OAuth revoked or expired — owner must reconnect social/GBP.";
  }
  if (/timeout|ETIMEDOUT|429|502|503|504|rate.?limit/i.test(msg)) {
    return "Transient Graph/GBP failure — safe to retry (max 3).";
  }
  if (/instagram needs a public HTTPS/i.test(msg)) {
    return "Instagram asset URL is not public HTTPS.";
  }
  return msg.trim() ? `Publish failed: ${msg.slice(0, 180)}` : "Failed social post with empty last_error.";
}

export function rootCauseForTwilio(errorCode: string): string {
  if (errorCode === "30007") return "Twilio 30007 — carrier filtered the SMS (spam/A2P). Escalate; do not retry blindly.";
  if (errorCode === "30034") return "Twilio 30034 — A2P 10DLC registration blocked the message.";
  return `Twilio carrier ${errorCode || "unknown"} — delivery failed.`;
}

export function proposeCopilotAction(question: string, facts?: Record<string, unknown>): ProposedCopilotAction | null {
  const text = question.trim();
  if (/run (a )?sweep|heal|self-heal|watchdog sweep/i.test(text)) {
    return { id: "run_watchdog_sweep", label: "Run watchdog sweep now", payload: {} };
  }
  if (/retry (failed )?post/i.test(text)) {
    const postId = String(facts?.postId || "").trim();
    const shopId = String(facts?.shopId || "").trim();
    if (postId && shopId) {
      return { id: "retry_failed_post", label: `Retry post ${postId}`, payload: { postId, shopId } };
    }
  }
  return null;
}

export function formatFactsBriefing(title: string, facts: unknown): string {
  const safe = redactSecrets(facts);
  const json = JSON.stringify(safe, null, 2);
  return `${title}\n\nGrounded in live tables (no invented metrics):\n${json}`;
}

/* ---------- Deterministic permission queue (side-effect free) ---------- */

export const COPILOT_PERMISSION_ACTIONS = [
  "lock_zernio_for_trials",
  "unlock_zernio_for_funded",
  "bump_funded_tenant_cap",
  "pause_non_essential_autopilot",
] as const;

export type CopilotPermissionActionId = (typeof COPILOT_PERMISSION_ACTIONS)[number];

export function isCopilotPermissionActionId(value: string): value is CopilotPermissionActionId {
  return (COPILOT_PERMISSION_ACTIONS as readonly string[]).includes(value);
}

export type MasterCopilotSeverity = "urgent_permission" | "action_needed" | "healthy";

export type MasterCopilotGuardrailsInput = {
  allow_new_zernio_profiles: boolean;
  allow_outbound_social_publish: boolean;
  max_funded_social_tenants: number;
};

export type MasterCopilotAutopilotControlsInput = {
  axiom_brand_autopilot: boolean;
  collage_auto_crop: boolean;
  concierge_widget: boolean;
  exit_intent_checkin: boolean;
  emergency_photo_triage: boolean;
};

export type MasterCopilotTenantCounts = {
  trial_locked: number;
  funded: number;
  past_due: number;
  paused: number;
};

export type MasterCopilotVendorRunwayPriority = {
  vendorId: string;
  label: string;
  status: "green" | "yellow" | "red";
  recommendedTopUpUsd: number;
  why: string;
};

export type MasterCopilotStateInput = {
  isSessionAttached: boolean;
  guardrails: MasterCopilotGuardrailsInput;
  autopilotControls: MasterCopilotAutopilotControlsInput;
  tenantCounts: MasterCopilotTenantCounts;
  oldestUnservedFundedHours: number;
  pendingActionQueueCount: number;
  twilioBalanceUsd?: number | null;
  vendorRunwayPriority?: MasterCopilotVendorRunwayPriority | null;
};

export type MasterCopilotQueueItem = {
  id: string;
  severity: MasterCopilotSeverity;
  title: string;
  why: string;
  whatWillHappen?: string;
  actionId?: CopilotPermissionActionId;
  approveLabel?: string;
  targetTab: string;
  targetControlId: string;
  spotlightPayLabel?: string;
  recommendedTopUpUsd?: number;
};

const SEVERITY_RANK: Record<MasterCopilotSeverity, number> = {
  urgent_permission: 0,
  action_needed: 1,
  healthy: 2,
};

export function assertUnlockZernioForFundedAllowed(fundedTenantCount: number): void {
  if (fundedTenantCount <= 0) {
    const error = new Error("No cash-settled tenants — cannot enable Zernio social switches yet.");
    (error as Error & { status: number }).status = 409;
    throw error;
  }
}

export function evaluateMasterCopilotQueue(input: MasterCopilotStateInput): MasterCopilotQueueItem[] {
  const items: MasterCopilotQueueItem[] = [];
  const funded = input.tenantCounts.funded;
  const gr = input.guardrails;
  const zernioOn = gr.allow_new_zernio_profiles || gr.allow_outbound_social_publish;
  const zernioFullyOn = gr.allow_new_zernio_profiles && gr.allow_outbound_social_publish;

  if (!input.isSessionAttached) {
    items.push({
      id: "rule_a_session",
      severity: "action_needed",
      title: "Attach Master Session to Unlock Live Controls",
      why: "The desk is in view-only mode until you attach the master session key.",
      targetTab: "COMMAND CENTER",
      targetControlId: "master-session-attach",
    });
  }

  if (input.vendorRunwayPriority && input.vendorRunwayPriority.status !== "green") {
    const vendor = input.vendorRunwayPriority;
    items.push({
      id: `rule_vendor_${vendor.vendorId}`,
      severity: vendor.status === "red" ? "urgent_permission" : "action_needed",
      title: "Vendor Payment / Top-Up Needed",
      why: vendor.why,
      whatWillHappen: `Spotlight opens ${vendor.label} with a $${vendor.recommendedTopUpUsd} quick top-up drawer and logs the outflow from Gear Guardian operating cash.`,
      targetTab: "COMMAND CENTER",
      targetControlId: `vendor-${vendor.vendorId}`,
      spotlightPayLabel: "Spotlight & Pay",
      recommendedTopUpUsd: vendor.recommendedTopUpUsd,
    });
  }

  if (funded === 0 && zernioOn) {
    items.push({
      id: "rule_b_trial_leak",
      severity: "urgent_permission",
      title: "URGENT: Lock Zernio Switches While Only $1 Trials Exist",
      why: "No tenant has settled $150/mo or $1,500 yet. Keeping Zernio ON exposes you to unbudgeted social API spend during $1 trials.",
      whatWillHappen: "Both Zernio platform switches flip OFF immediately. Trial tenants stay locked until Stripe funds a real plan.",
      actionId: "lock_zernio_for_trials",
      approveLabel: "Approve: Turn Zernio Switches OFF",
      targetTab: "COMMAND CENTER",
      targetControlId: "zernio-guardrails-card",
    });
  }

  if (funded >= 1 && !zernioFullyOn) {
    const urgent = input.oldestUnservedFundedHours >= 2;
    items.push({
      id: "rule_c_funded_wait",
      severity: urgent ? "urgent_permission" : "action_needed",
      title: urgent
        ? "URGENT PERMISSION: Unlock Social Autopilot for Cash-Settled Client"
        : "Funded Client Ready — Turn ON Zernio Social Switches",
      why: "At least one client cleared $150/mo or $1,500 in Stripe, but Zernio profile creation or outbound publishing is still switched OFF.",
      whatWillHappen:
        "Both Zernio switches turn ON so funded clients can connect profiles and Autopilot can publish after your quotas allow.",
      actionId: "unlock_zernio_for_funded",
      approveLabel: "Approve: Turn Zernio Switches ON",
      targetTab: "COMMAND CENTER",
      targetControlId: "zernio-guardrails-card",
    });
  }

  if (funded >= gr.max_funded_social_tenants && gr.max_funded_social_tenants > 0) {
    items.push({
      id: "rule_d_cap",
      severity: "action_needed",
      title: "Funded Social Tenant Cap Reached",
      why: "Active funded social tenants hit max_funded_social_tenants. Raise the cap by +5 so the next paying client isn't blocked.",
      whatWillHappen: "max_funded_social_tenants increases by 5 (hard cap 100).",
      actionId: "bump_funded_tenant_cap",
      approveLabel: "Approve: Raise Cap (+5)",
      targetTab: "COMMAND CENTER",
      targetControlId: "zernio-max-tenants",
    });
  }

  if (typeof input.twilioBalanceUsd === "number" && input.twilioBalanceUsd < 25) {
    const urgent = input.twilioBalanceUsd < 10;
    items.push({
      id: "rule_e_twilio",
      severity: urgent ? "urgent_permission" : "action_needed",
      title: "Low Twilio Balance — Protect Live Client Calls & SMS",
      why: "Twilio balance is below $25. Top up billing so live contractor call forwarding and booking SMS never interrupt, or pause non-essential autopilot tasks.",
      whatWillHappen:
        "Axiom brand Autopilot posts pause; concierge + emergency photo triage stay ON for live booking flows.",
      actionId: "pause_non_essential_autopilot",
      approveLabel: "Approve: Pause Non-Essential Autopilot",
      targetTab: "MARGIN PROTECTION",
      targetControlId: "margin-protection-vendors",
    });
  }

  if (input.tenantCounts.past_due > 0) {
    items.push({
      id: "rule_f_past_due",
      severity: "action_needed",
      title: "Past-Due Subscriptions Need Billing Review",
      why: `${input.tenantCounts.past_due} tenant(s) are past_due — social autopilot and publishing should stay paused until Stripe recovers.`,
      targetTab: "STRIPE TRIALS ($1)",
      targetControlId: "stripe-trials-panel",
    });
  }

  if (input.pendingActionQueueCount > 0) {
    items.push({
      id: "rule_f_queue",
      severity: "action_needed",
      title: "Action Queue Has Pending Owner Approvals",
      why: `${input.pendingActionQueueCount} draft(s) or collage posts are waiting for your approve/reject decision before anything goes live.`,
      targetTab: "ACTION QUEUE",
      targetControlId: "action-queue-panel",
    });
  }

  if (!items.length) {
    items.push({
      id: "rule_g_healthy",
      severity: "healthy",
      title: "All Systems Nominal — Guardrails & Billing Locks Verified",
      why: "Session attached, Zernio switches match cash-settled billing, caps look healthy, and no urgent desk queues are backing up.",
      targetTab: "COMMAND CENTER",
      targetControlId: "master-command-console",
    });
  }

  return items.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
}

/** Maps copilot tab labels to `/master` section ids. */
export function masterCopilotTabToSection(tab: string): string {
  const key = tab.trim().toUpperCase();
  if (key.includes("ACTION QUEUE")) return "queue";
  if (key.includes("MARGIN")) return "margin";
  if (key.includes("STRIPE") || key.includes("TRIAL")) return "trials";
  return "command";
}
