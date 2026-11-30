import assert from "node:assert/strict";
import test from "node:test";
import { inspectDatabaseUrl, pgConnectionOptions } from "./db-url.ts";

test("DATABASE_URL inspection never requires the password and flags placeholders", () => {
  assert.equal(inspectDatabaseUrl(undefined).set, false);
  const ok = inspectDatabaseUrl("postgresql://user:secret@db.neon.tech/neondb");
  assert.equal(ok.set, true);
  assert.equal(ok.protocolOk, true);
  assert.equal(ok.parseOk, true);
  assert.equal(ok.placeholderHost, false);
  assert.equal(inspectDatabaseUrl("postgres://u:p@db.example.com/app", { production: true }).placeholderHost, true);
  assert.equal(inspectDatabaseUrl("postgres://u:p@localhost:5432/app", { production: true }).cloudRisk, true);
  assert.equal(inspectDatabaseUrl("not-a-dsn").protocolOk, false);
  assert.doesNotMatch(JSON.stringify(ok), /secret/);
});

const BASE = "postgresql://u:p@aws-0-us-east-1.pooler.supabase.com";

test("plain sslmode=require gets libpq semantics instead of pg's verify-full", () => {
  const opts = pgConnectionOptions(`${BASE}:5432/postgres?sslmode=require`);
  assert.deepEqual(opts.ssl, { rejectUnauthorized: false });
  assert.ok(!opts.connectionString.includes("sslmode"));
  assert.equal(opts.poolerMode, "session");
});

test("uselibpqcompat URLs and verify-full pass through unchanged", () => {
  const compat = `${BASE}:6543/postgres?sslmode=require&uselibpqcompat=true`;
  assert.equal(pgConnectionOptions(compat).connectionString, compat);
  assert.equal(pgConnectionOptions(compat).ssl, undefined);
  assert.equal(pgConnectionOptions(compat).poolerMode, "transaction");
  const strict = `${BASE}:5432/postgres?sslmode=verify-full`;
  assert.equal(pgConnectionOptions(strict).connectionString, strict);
});

test("non-pooler hosts are direct", () => {
  assert.equal(pgConnectionOptions("postgres://u:p@db.abc.supabase.co:5432/postgres").poolerMode, "direct");
});
