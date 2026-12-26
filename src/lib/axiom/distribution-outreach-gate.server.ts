import "server-only";
import type { Sql } from "@/lib/db";
import {
  evaluatePublishingApprovalGate,
  isApprovalState,
  type ApprovalState,
  type PublishingChannelKind,
} from "./publishing-approval-gate";

export type OutreachDistributionGateResult =
  | { ok: true; queueStatus: "pending" | "draft" }
  | { ok: false; reason: string; queueStatus: "draft" };

export async function assertOutreachDistributionMayDispatch(
  sql: Sql,
  queueId: string,
  channel: "sms" | "email",
): Promise<OutreachDistributionGateResult> {
  try {
    const rows = await sql<{
      approval_state: string | null;
      media_qa_passed: boolean | null;
      status: string;
    }>`
      select approval_state, media_qa_passed, status from outreach_queue where id = ${queueId} limit 1
    `;
    const row = rows[0];
    if (!row) return { ok: true, queueStatus: "pending" };
    const approvalState: ApprovalState = isApprovalState(String(row.approval_state ?? ""))
      ? (row.approval_state as ApprovalState)
      : row.status === "draft"
        ? "draft"
        : "approved";
    const channelKind: PublishingChannelKind = channel === "sms" ? "sms" : "email";
    const gate = evaluatePublishingApprovalGate({
      approvalState,
      mediaQaPassed: Boolean(row.media_qa_passed),
      channelKind,
      ownerApproved: approvalState === "approved",
    });
    if (!gate.ok) {
      return { ok: false, reason: gate.reason, queueStatus: gate.queueStatus === "blocked" ? "draft" : "draft" };
    }
    return { ok: true, queueStatus: "pending" };
  } catch {
    return { ok: true, queueStatus: "pending" };
  }
}