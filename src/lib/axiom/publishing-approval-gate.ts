/**
 * Approval-gated publishing: SMS/voice draft until QA + sign-off; social & ads guarded separately.
 */

export const APPROVAL_STATES = ["draft", "approved", "published", "blocked"] as const;
export type ApprovalState = (typeof APPROVAL_STATES)[number];

export type PublishingChannelKind = "sms" | "voice" | "organic_social" | "paid_ad" | "email";

export type PublishingApprovalRow = {
  approvalState: ApprovalState;
  mediaQaPassed: boolean;
  channelKind: PublishingChannelKind;
  ownerApproved?: boolean;
  adSpendCapCents?: number;
  plannedSpendCents?: number;
};

export type PublishingGateResult =
  | { ok: true; queueStatus: "pending" | "draft" }
  | { ok: false; reason: string; queueStatus: "draft" | "blocked" };

export function isApprovalState(value: string): value is ApprovalState {
  return (APPROVAL_STATES as readonly string[]).includes(value);
}

export function evaluatePublishingApprovalGate(row: PublishingApprovalRow): PublishingGateResult {
  if (row.approvalState === "blocked") {
    return { ok: false, reason: "Publishing blocked by owner", queueStatus: "blocked" };
  }
  if (row.approvalState === "published") {
    return { ok: true, queueStatus: "pending" };
  }

  const needsOwner = row.channelKind === "organic_social" || row.channelKind === "paid_ad";
  const ownerOk = row.ownerApproved === true || row.approvalState === "approved";

  if (row.channelKind === "sms" || row.channelKind === "voice" || row.channelKind === "email") {
    if (!row.mediaQaPassed) {
      return { ok: false, reason: "media_qa_passed required before live SMS/voice/email", queueStatus: "draft" };
    }
    if (!ownerOk) {
      return { ok: false, reason: "owner approval required before live outreach", queueStatus: "draft" };
    }
    return { ok: true, queueStatus: "pending" };
  }

  if (row.channelKind === "organic_social") {
    if (!row.mediaQaPassed) {
      return { ok: false, reason: "organic social requires media QA", queueStatus: "draft" };
    }
    if (!ownerOk) {
      return { ok: false, reason: "organic social requires one-click owner sign-off", queueStatus: "draft" };
    }
    return { ok: true, queueStatus: "pending" };
  }

  if (row.channelKind === "paid_ad") {
    const cap = Math.max(0, row.adSpendCapCents ?? 0);
    const planned = Math.max(0, row.plannedSpendCents ?? 0);
    if (cap <= 0) {
      return { ok: false, reason: "paid ad draft missing spend cap", queueStatus: "draft" };
    }
    if (planned > cap) {
      return { ok: false, reason: "planned spend exceeds ad_spend_cap_cents", queueStatus: "draft" };
    }
    if (!row.mediaQaPassed || !ownerOk) {
      return { ok: false, reason: "paid ad requires media QA and owner approval", queueStatus: "draft" };
    }
    return { ok: true, queueStatus: "pending" };
  }

  return { ok: true, queueStatus: "pending" };
}

/** Map legacy shop_social_posts.status rows to approval_state when column missing in reads. */
export function inferApprovalStateFromLegacyStatus(status: string): ApprovalState {
  const s = status.toLowerCase();
  if (s === "sent" || s === "delivered" || s === "posted" || s === "complete") return "published";
  if (s === "queued" || s === "approved" || s === "pending_approval") return "approved";
  if (s === "failed" || s === "blocked") return "blocked";
  return "draft";
}

export function socialPostChannelKind(channelsJson: string): PublishingChannelKind {
  const raw = channelsJson.toLowerCase();
  if (/paid|meta_ads|google_ads|ad_buy/.test(raw)) return "paid_ad";
  return "organic_social";
}