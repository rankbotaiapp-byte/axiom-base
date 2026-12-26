import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  persistDepositAppointmentWithAttribution,
  shouldRetryAppointmentInsertWithoutIsSimulated,
} from "./storefront-booking-persist.ts";

const root = join(dirname(fileURLToPath(import.meta.url)));

test("shouldRetryAppointmentInsertWithoutIsSimulated only matches missing is_simulated column", () => {
  assert.equal(shouldRetryAppointmentInsertWithoutIsSimulated(new Error("column is_simulated does not exist")), true);
  assert.equal(shouldRetryAppointmentInsertWithoutIsSimulated(new Error("duplicate key value")), false);
});

test("persistDepositAppointmentWithAttribution retries without is_simulated but surfaces other failures", async () => {
  const calls: boolean[] = [];
  const ok = await persistDepositAppointmentWithAttribution(async (includeIsSimulated) => {
    calls.push(includeIsSimulated);
    if (includeIsSimulated) throw new Error("column is_simulated of relation appointments does not exist");
  });
  assert.equal(ok.ok, true);
  assert.deepEqual(calls, [true, false]);

  const failed = await persistDepositAppointmentWithAttribution(async () => {
    throw new Error("connection reset");
  });
  assert.equal(failed.ok, false);
  if (!failed.ok) assert.equal(failed.code, "insert_failed");
});

test("deposit-hold server keeps attribution_json on every insert variant", () => {
  const source = readFileSync(join(root, "storefront-job-lead.server.ts"), "utf8");
  const fn = source.slice(source.indexOf("async function insertDepositHoldAppointmentRow"));
  const end = fn.indexOf("export async function createJobLeadDepositHold");
  const block = fn.slice(0, end > 0 ? end : fn.length);
  const inserts = block.match(/insert into appointments/gi) ?? [];
  assert.ok(inserts.length >= 2, "expected desk and no-desk insert shapes");
  assert.match(block, /attribution_json/g);
  const depositSection = source.slice(
    source.indexOf("export async function createJobLeadDepositHold"),
    source.indexOf("function phonesMatch"),
  );
  assert.match(depositSection, /appointment_persist_failed/);
  assert.match(depositSection, /persistDepositAppointmentWithAttribution/);
  assert.doesNotMatch(depositSection, /attribution_json[\s\S]*\.catch\(\(\) => undefined\)/);
});