import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { SMOKE_TEST_BATCH_PLUMBING_ELECTRICAL } from "./smoke-test-cohort";
import { morningPreloadRowExcluded } from "./morning-outreach-preload-guards";

describe("morningPreloadRowExcluded", () => {
  test("skips 555 placeholder phones", () => {
    const row = morningPreloadRowExcluded({
      contactPhone: "(541) 555-0100",
      outreachStatus: "queued",
      smokeTestBatch: null,
    });
    assert.equal(row.excluded, true);
    assert.equal(row.reason, "reserved_555");
  });

  test("skips outreach_status draft even when outreach would otherwise qualify", () => {
    const row = morningPreloadRowExcluded({
      contactPhone: "5416596375",
      outreachStatus: "draft",
      smokeTestBatch: null,
    });
    assert.equal(row.excluded, true);
    assert.equal(row.reason, "outreach_status_draft");
  });

  test("skips any non-null smoke_test_batch including plumbing_electrical_5", () => {
    const row = morningPreloadRowExcluded({
      contactPhone: "5416603545",
      outreachStatus: "queued",
      smokeTestBatch: SMOKE_TEST_BATCH_PLUMBING_ELECTRICAL,
    });
    assert.equal(row.excluded, true);
    assert.equal(row.reason, "smoke_test_batch");
  });

  test("allows clean production-style rows", () => {
    const row = morningPreloadRowExcluded({
      contactPhone: "5417733035",
      outreachStatus: "queued",
      smokeTestBatch: null,
    });
    assert.equal(row.excluded, false);
    assert.equal(row.reason, "");
  });
});