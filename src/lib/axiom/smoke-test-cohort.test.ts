import assert from "node:assert/strict";
import test from "node:test";
import { evaluateSmokeDispatchGate, type SmokeLeadGateRow } from "./smoke-test-cohort.ts";

const smokeRow = (over: Partial<SmokeLeadGateRow> = {}): SmokeLeadGateRow => ({
  leadSlug: "stedfast-plumbing-drain",
  smokeTestBatch: "plumbing_electrical_5",
  mediaQaPassed: false,
  outreachApproved: false,
  outreachStatus: "draft",
  ...over,
});

test("evaluateSmokeDispatchGate allows non-smoke leads through as pending", () => {
  const gate = evaluateSmokeDispatchGate({
    row: { ...smokeRow(), smokeTestBatch: "" },
    previewOk: false,
  });
  assert.equal(gate.ok, true);
  assert.equal(gate.queueStatus, "pending");
});

test("evaluateSmokeDispatchGate blocks smoke cohort until QA, approval, and preview", () => {
  const blocked = evaluateSmokeDispatchGate({ row: smokeRow(), previewOk: false });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.queueStatus, "draft");
  assert.match(blocked.reason, /media_qa_passed/);

  const ready = evaluateSmokeDispatchGate({
    row: smokeRow({ mediaQaPassed: true, outreachApproved: true }),
    previewOk: true,
  });
  assert.equal(ready.ok, true);
  assert.equal(ready.queueStatus, "pending");
});