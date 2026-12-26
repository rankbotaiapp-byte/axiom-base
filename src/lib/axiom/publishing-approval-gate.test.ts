import assert from "node:assert/strict";
import test from "node:test";
import { evaluatePublishingApprovalGate } from "./publishing-approval-gate.ts";

test("SMS stays draft until media QA and owner approval", () => {
  const blocked = evaluatePublishingApprovalGate({
    approvalState: "draft",
    mediaQaPassed: false,
    channelKind: "sms",
  });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.queueStatus, "draft");

  const ready = evaluatePublishingApprovalGate({
    approvalState: "approved",
    mediaQaPassed: true,
    channelKind: "sms",
    ownerApproved: true,
  });
  assert.equal(ready.ok, true);
  assert.equal(ready.queueStatus, "pending");
});

test("paid ad enforces spend cap", () => {
  const over = evaluatePublishingApprovalGate({
    approvalState: "approved",
    mediaQaPassed: true,
    channelKind: "paid_ad",
    ownerApproved: true,
    adSpendCapCents: 5000,
    plannedSpendCents: 8000,
  });
  assert.equal(over.ok, false);
  assert.match(over.reason, /ad_spend_cap_cents/i);
});