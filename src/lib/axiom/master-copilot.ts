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
