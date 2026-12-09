export const JOB_LEAD_TIME_WINDOWS = [
  "Today ASAP / Emergency",
  "Today Afternoon",
  "Tomorrow Morning",
] as const;

export type JobLeadTimeWindow = (typeof JOB_LEAD_TIME_WINDOWS)[number];

export type JobLeadStatus = "pending_slot" | "slot_locked" | "ACCEPTED";

export type JobLeadMeta = {
  job_lead_status?: JobLeadStatus;
  issue_summary?: string;
  zip_or_city?: string;
  time_window?: string;
  claim_token?: string;
  claim_deadline_iso?: string;
  contractor_notified_at?: string;
  homeowner_hold_sent_at?: string;
  contractor_nudge_sent_at?: string;
  accepted_at?: string;
  triage_ref?: string;
  preferred_employee_id?: string;
  preferred_employee_name?: string;
};

export function parseJobLeadMeta(raw: unknown): JobLeadMeta {
  if (!raw || typeof raw !== "object") return {};
  const row = raw as Record<string, unknown>;
  const answers =
    row.answers && typeof row.answers === "object" ? (row.answers as Record<string, unknown>) : row;
  const status = String(answers.job_lead_status || "");
  const job_lead_status =
    status === "pending_slot" || status === "slot_locked" || status === "ACCEPTED"
      ? (status as JobLeadStatus)
      : undefined;
  return {
    job_lead_status,
    issue_summary: String(answers.issue_summary || answers.issue || "").slice(0, 240),
    zip_or_city: String(answers.zip_or_city || answers.zip || answers.city || "").slice(0, 80),
    time_window: String(answers.time_window || "").slice(0, 80),
    claim_token: String(answers.claim_token || "").slice(0, 80),
    claim_deadline_iso: String(answers.claim_deadline_iso || "").slice(0, 40),
    contractor_notified_at: String(answers.contractor_notified_at || "").slice(0, 40),
    homeowner_hold_sent_at: String(answers.homeowner_hold_sent_at || "").slice(0, 40),
    contractor_nudge_sent_at: String(answers.contractor_nudge_sent_at || "").slice(0, 40),
    accepted_at: String(answers.accepted_at || "").slice(0, 40),
    triage_ref: String(answers.triage_ref || "").slice(0, 80),
    preferred_employee_id: String(answers.preferred_employee_id || "").slice(0, 80),
    preferred_employee_name: String(answers.preferred_employee_name || "").slice(0, 80),
  };
}

export function mergeJobLeadAnswers(
  base: Record<string, string>,
  patch: Record<string, string | undefined>,
): Record<string, string> {
  const next = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    next[key] = value.slice(0, 400);
  }
  return next;
}

export function isOwnerJobAcceptReply(body: string): boolean {
  const trimmed = body.trim();
  return /^1\b/.test(trimmed) || trimmed === "1";
}

export function contractorNewJobSms(input: {
  businessName: string;
  customerLabel: string;
  city: string;
  issueSummary: string;
  timeWindow: string;
  magicLink: string;
}): string {
  const issue = input.issueSummary.slice(0, 120) || "Service request";
  const window = input.timeWindow || "ASAP";
  return (
    `[NEW JOB - ${input.businessName}] ${input.customerLabel} in ${input.city}: "${issue}" | ` +
    `Window: ${window}. Reply 1 to ACCEPT & text customer confirmation, or open details: ${input.magicLink}`
  ).slice(0, 1500);
}

export function homeownerAcceptedSms(input: { businessName: string; timeWindow: string }): string {
  const window = input.timeWindow || "visit";
  return `${input.businessName} locked in your ${window} request and is reviewing details now. Reply here anytime.`;
}

export function homeownerUnclaimedHoldSms(input: { businessName: string; timeWindow: string }): string {
  const window = input.timeWindow || "visit";
  return `Got your request for ${input.businessName} — your ${window} spot is held and a tech is reviewing it now.`;
}

export const JOB_LEAD_ESCALATION_MS = 3 * 60_000;