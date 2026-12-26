import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { runStorefrontPulseRecord } from "./storefront-pulse-handler.ts";

const root = join(dirname(fileURLToPath(import.meta.url)));

test("runStorefrontPulseRecord returns failure when record throws", async () => {
  const ok = await runStorefrontPulseRecord(async () => undefined);
  assert.deepEqual(ok, { ok: true });

  const failed = await runStorefrontPulseRecord(async () => {
    throw new Error("shop_storefront_pulse missing");
  });
  assert.equal(failed.ok, false);
  if (!failed.ok) {
    assert.equal(failed.httpStatus, 500);
    assert.equal(failed.error, "pulse_record_failed");
    assert.match(failed.detail, /shop_storefront_pulse/);
  }
});

test("pulse API route logs failures and does not swallow errors as ok: true", () => {
  const route = readFileSync(join(root, "../../app/api/storefront/pulse/route.ts"), "utf8");
  assert.match(route, /runStorefrontPulseRecord/);
  assert.match(route, /console\.error\("\[storefront\/pulse\]"/);
  assert.match(route, /status: recorded\.httpStatus/);
  assert.doesNotMatch(route, /catch \{\s*return NextResponse\.json\(\{ ok: true \}\)/);
});