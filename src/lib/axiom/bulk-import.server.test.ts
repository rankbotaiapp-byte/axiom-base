import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const INVALID_CSV =
  "Business,City,County,Niche,Email,Phone\n" +
  ",Medford,Jackson,Plumbing,a@b.com,5415551234\n" +
  "Bad Email Shop,Medford,Jackson,Plumbing,not-email,5415559999\n";

test("importBulkLeadsForDesk invalid-only CSV returns 200-shaped result without touching Postgres", async () => {
  const prev = process.env.DATABASE_URL;
  process.env.DATABASE_URL = "postgres://invalid-down:invalid@127.0.0.1:9/none";
  try {
    const { importBulkLeadsForDesk } = await import("./bulk-import.server.ts");
    const result = await importBulkLeadsForDesk("master-owner", { csv: INVALID_CSV, leads: [] });
    assert.equal(result.inserted, 0);
    assert.equal(result.updated, 0);
    assert.equal(result.unchanged, 0);
    assert.equal(result.invalidCount, 2);
    assert.equal(result.invalid.length, 2);
  } finally {
    if (prev === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prev;
  }
});

test("importBulkLeadsForDesk plans validation before any getSql import in source", () => {
  const src = readFileSync(new URL("./bulk-import.server.ts", import.meta.url), "utf8");
  const fnStart = src.indexOf("export async function importBulkLeadsForDesk");
  assert.ok(fnStart >= 0);
  const fnBody = src.slice(fnStart, src.indexOf("export type RegistrySweepBatch"));
  const early = fnBody.indexOf("if (toWrite.length === 0) return totals;");
  const getSql = fnBody.indexOf('await import("../db.ts")');
  assert.ok(early >= 0 && getSql >= 0);
  assert.ok(early < getSql, "validation-only early return must precede getSql()");
});