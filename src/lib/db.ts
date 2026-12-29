import dns from "node:dns";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Pool, types as pgTypes } from "pg";

dns.setDefaultResultOrder("ipv4first");
import { isDatabaseUnavailable } from "../../scripts/db-availability.mjs";
import { pendingMigrations } from "../../scripts/migration-plan.mjs";
import { DatabaseConfigError, inspectDatabaseUrl, pgConnectionOptions } from "./db-url";

export { isDatabaseUnavailable };
export { DatabaseConfigError, inspectDatabaseUrl, databaseUrlUsable } from "./db-url";

/** Which database backend is active. Music and contractor niches live in 0008. */
export type DbSource = "neon" | "pglite";

// An empty/whitespace DATABASE_URL (an easy misconfig in deploy UIs) must mean
// "unset" — otherwise production would silently run on the PGLite fallback.
const rawDatabaseUrl =
  typeof process !== "undefined" ? process.env.DATABASE_URL : undefined;
const databaseUrl =
  rawDatabaseUrl && rawDatabaseUrl.trim() ? rawDatabaseUrl : undefined;

/**
 * Active backend: Postgres at `DATABASE_URL` when that variable is set.
 * Pending migrations run on boot, and rows survive a restart.
 * With no URL, the process uses an in-memory Postgres and drops those rows
 * when it exits. Set `DATABASE_URL` to keep leads, shops, and nurture loops.
 */
export const dbSource: DbSource = databaseUrl ? "neon" : "pglite";

/**
 * Minimal shared SQL surface, satisfied by both Neon and PGLite. Both the
 * tagged-template and `.query()` forms resolve to an array of row objects:
 *
 *   const sql = await getSql();
 *   const rows = await sql`select * from todos where id = ${id}`; // parameterized
 *   const rows2 = await sql.query("select * from todos where id = $1", [id]);
 */
export interface Sql {
  <T = Record<string, unknown>>(
    strings: TemplateStringsArray,
    ...values: unknown[]
  ): Promise<T[]>;
  query<T = Record<string, unknown>>(
    text: string,
    params?: unknown[],
  ): Promise<T[]>;
}

/**
 * Init state lives on globalThis as promises: dev HMR creates new instances of
 * this module, and two instances racing module-level state would open a second
 * pool or run two concurrent PGLite migration passes (whose duplicate
 * `_migrations` insert rejects — and would get memoized, poisoning every later
 * `getSql()`). A failed init clears its slot so the next call retries.
 */
const globalRef = globalThis as typeof globalThis & {
  __pgSqlPromise__?: Promise<Sql>;
  __pgPool__?: import("pg").Pool;
  __pgliteInstance__?: Promise<import("@electric-sql/pglite").PGlite>;
  __pgliteMigrateChain__?: Promise<void>;
  __pgMigratePromise__?: Promise<void>;
  __pgHostDeferred__?: boolean;
  __pgOfflineWarned__?: boolean;
  __pgDeferredAt__?: number;
};

/** Local-only: retry hosted Postgres after a DNS/pooler blip instead of empty SQL forever. */
const HOST_RECONNECT_MS = 8_000;

/** Next sets this while compiling routes — no PGLite migrations or pool probes during `next build`. */
function isNextProductionBuild(): boolean {
  return process.env.NEXT_PHASE === "phase-production-build";
}
let sqlPromise: Promise<Sql> | null = null;

function localDevelopment() {
  return process.env.NODE_ENV !== "production";
}

/** DNS, pooler, and malformed DATABASE_URL must not crash the process. */
function deferHostedDatabase(err: unknown) {
  const configFail = err instanceof DatabaseConfigError;
  const unreachable = isDatabaseUnavailable(err);
  if (!configFail && !unreachable) return false;
  if (!globalRef.__pgHostDeferred__) {
    console.warn(
      configFail
        ? "[db] DATABASE_URL is missing or not a usable Postgres URL. Queries stay empty until it is fixed."
        : "[db] hosted postgres is unreachable (DNS or network). The process is staying up without it.",
    );
  }
  globalRef.__pgHostDeferred__ = true;
  globalRef.__pgDeferredAt__ = Date.now();
  return true;
}

function clearHostedDeferralForRetry(): boolean {
  if (!localDevelopment() || !globalRef.__pgHostDeferred__) return false;
  const at = globalRef.__pgDeferredAt__ ?? 0;
  if (at && Date.now() - at < HOST_RECONNECT_MS) return false;
  globalRef.__pgHostDeferred__ = false;
  globalRef.__pgSqlPromise__ = undefined;
  globalRef.__pgMigratePromise__ = undefined;
  globalRef.__pgOfflineWarned__ = false;
  sqlPromise = null;
  const old = globalRef.__pgPool__;
  globalRef.__pgPool__ = undefined;
  if (old) void old.end().catch(() => undefined);
  return true;
}

/**
 * Result-type parity: Postgres sends every value as text plus a type OID — the
 * JS value is the DRIVER's parsing choice, and pg and PGLite disagree (pg:
 * int8 -> string, date -> local-midnight Date; PGLite: int8 -> BigInt, which
 * JSON.stringify rejects, date -> UTC Date). Normalize both so preview and
 * production return identical, JSON-safe shapes:
 *   int8/bigint (incl. count(*)) -> number (past 2^53 loses precision — cast
 *                                   `::text` if you ever need huge integers)
 *   date                         -> 'YYYY-MM-DD' string
 *   interval                     -> Postgres interval text
 * numeric already comes back as a string on both (arbitrary precision).
 */
const OID_INT8 = 20;
const OID_DATE = 1082;
const OID_INTERVAL = 1186;
const identity = (v: string) => v;

function isStatementTimeout(err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  const code = err && typeof err === "object" && "code" in err ? String((err as { code?: unknown }).code ?? "") : "";
  return code === "57014" || /statement timeout/i.test(message);
}

function isUndefinedColumn(err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  const code = err && typeof err === "object" && "code" in err ? String((err as { code?: unknown }).code ?? "") : "";
  return code === "42703" || /column ".*" does not exist/i.test(message);
}

function migrationsDirectory() {
  return join(process.cwd(), "migrations");
}

/** Hosted Postgres must read SQL from disk. Vite's glob can keep a stale copy. */
function diskMigrationSources(): Record<string, string> {
  const dir = migrationsDirectory();
  const sources: Record<string, string> = {};
  for (const name of readdirSync(dir)) {
    if (!name.endsWith(".sql")) continue;
    sources[`/migrations/${name}`] = readFileSync(join(dir, name), "utf8");
  }
  return sources;
}

function transientDbError(err: unknown) {
  const message = err instanceof Error ? err.message : "";
  const code = err && typeof err === "object" && "code" in err ? String((err as { code?: unknown }).code ?? "") : "";
  if (isStatementTimeout(err)) return false;
  return (
    code === "ENOTFOUND" ||
    code === "EAI_AGAIN" ||
    code === "ECONNRESET" ||
    code === "ECONNREFUSED" ||
    code === "ETIMEDOUT" ||
    code === "08000" ||
    code === "08003" ||
    code === "08006" ||
    code === "57P01" ||
    /connection terminated|connection timeout|timeout expired|ENOTFOUND|ECONNRESET|EAI_AGAIN|getaddrinfo/i.test(message)
  );
}

async function withDbRetry<T>(run: () => Promise<T>): Promise<T> {
  let last: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await run();
    } catch (err) {
      last = err;
      if (!transientDbError(err) || attempt === 2) throw err;
      await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
    }
  }
  throw last;
}

type Run = <T>(text: string, params: unknown[]) => Promise<T[]>;

const SQL_FRAGMENT = Symbol("sqlFragment");

type SqlFragment = {
  readonly [SQL_FRAGMENT]: true;
  readonly text: string;
  readonly params: unknown[];
};

function isSqlFragment(value: unknown): value is SqlFragment {
  return Boolean(value && typeof value === "object" && SQL_FRAGMENT in value);
}

function compileSql(strings: TemplateStringsArray, values: unknown[]): { text: string; params: unknown[] } {
  let text = strings[0] ?? "";
  const params: unknown[] = [];
  for (let i = 0; i < values.length; i += 1) {
    const value = values[i];
    if (isSqlFragment(value)) {
      const offset = params.length;
      text += value.text.replace(/\$(\d+)/g, (_, n: string) => `$${offset + Number(n)}`);
      params.push(...value.params);
    } else {
      params.push(value);
      text += `$${params.length}`;
    }
    text += strings[i + 1] ?? "";
  }
  return { text, params };
}

/**
 * Wrap a query runner in the tagged-template + `.query()` `Sql` surface.
 * Nested `sql`…`` values are inlined (lazy fragments) so helpers like
 * `sql`(lower(trade_type) = …)` compose instead of running as their own query.
 */
function toSql(run: Run): Sql {
  const sql = (<T = Record<string, unknown>>(strings: TemplateStringsArray, ...values: unknown[]) => {
    const compiled = compileSql(strings, values);
    let pending: Promise<T[]> | undefined;
    const execute = () => {
      pending ??= run<T>(compiled.text, compiled.params);
      return pending;
    };
    const fragment: SqlFragment & Promise<T[]> = {
      [SQL_FRAGMENT]: true,
      text: compiled.text,
      params: compiled.params,
      then(onFulfilled, onRejected) {
        return execute().then(onFulfilled, onRejected);
      },
      catch(onRejected) {
        return execute().catch(onRejected);
      },
      finally(onFinally) {
        return execute().finally(onFinally);
      },
      get [Symbol.toStringTag]() {
        return "Promise";
      },
    } as SqlFragment & Promise<T[]>;
    return fragment;
  }) as unknown as Sql;
  sql.query = <T = Record<string, unknown>>(text: string, params: unknown[] = []) =>
    run<T>(text, params);
  return sql;
}

/**
 * Apply pending `migrations/*.sql` to the Postgres named by `DATABASE_URL`.
 * The build step also runs this. Boot runs it again so a long-lived server
 * picks up a new file without waiting for the next deploy, including send-window
 * columns. Applied names live
 * in `_migrations`, so a restart does not re-run them or touch existing rows.
 */
async function migratePostgres(): Promise<void> {
  if (!databaseUrl) return;
  await withDbRetry(() => migratePostgresConnected());
}

async function migratePostgresConnected(): Promise<void> {
  if (!databaseUrl) return;
  const { Pool } = await import("pg");
  const { connectionString, ssl } = pgConnectionOptions(databaseUrl);
  const pool = new Pool({
    connectionString,
    ssl,
    max: 1,
    keepAlive: true,
    connectionTimeoutMillis: localDevelopment() ? 4_000 : 10_000,
  });
  pool.on("error", (err) => {
    console.error("[db] connection dropped", err instanceof Error ? err.message : err);
  });
  try {
  const client = await pool.connect();
  client.on("error", (err) => {
    console.error("[db] connection dropped", err instanceof Error ? err.message : err);
  });
  try {
    if (localDevelopment()) {
      try {
        // A stuck index must not hold the dev server for the role's full timeout.
        await client.query("set statement_timeout = '20s'");
      } catch {
        // The role may forbid changing it. A timeout below is still non-fatal locally.
      }
    }
    await client.query(
      "create table if not exists _migrations (name text primary key, applied_at timestamptz not null default now())",
    );
    const applied = (await client.query<{ name: string }>("select name from _migrations")).rows.map(
      (row) => row.name,
    );
    const migrations = diskMigrationSources();
    for (const { name, path } of pendingMigrations(Object.keys(migrations), applied)) {
      try {
        await client.query("BEGIN");
        await client.query(migrations[path]);
        await client.query(
          "insert into _migrations (name) values ($1) on conflict (name) do nothing",
          [name],
        );
        await client.query("COMMIT");
        console.info(`[db] applied ${name}`);
      } catch (err) {
        try {
          await client.query("ROLLBACK");
        } catch {
          // Keep the original migration error if the connection already died.
        }
        if (
          localDevelopment() &&
          (isStatementTimeout(err) || isUndefinedColumn(err) || transientDbError(err))
        ) {
          const message = err instanceof Error ? err.message : String(err);
          console.warn(
            `[db] skipped ${name} this boot (${message}). Local development is staying up.`,
          );
          if (transientDbError(err)) return;
          continue;
        }
        console.error(`[db] migration failed: ${name}`);
        throw err;
      }
    }
  } finally {
    client.release();
  }
  } finally {
    await pool.end();
  }
}

function migratePostgresOnce(): Promise<void> {
  if (globalRef.__pgHostDeferred__) return Promise.resolve();
  globalRef.__pgMigratePromise__ ??= migratePostgres().catch((err) => {
    if (deferHostedDatabase(err)) return;
    globalRef.__pgMigratePromise__ = undefined;
    throw err;
  });
  return globalRef.__pgMigratePromise__;
}

/**
 * Single process-wide `pg` Pool for hosted Postgres.
 *
 * Better Auth and app data MUST share this. Two separate pools (auth default 10 +
 * app max 10) against a Supabase/Neon pooler exhaust slots and surface as
 * `Connection terminated unexpectedly` during Playwright / login storms —
 * not because Playwright workers are too high (E2E already uses workers:1).
 *
 * Local/dev keeps the pool tiny and recycles idle clients quickly so a dead
 * pooler socket cannot pin the process.
 */
/** Shared `pg` pool for hosted Postgres (alias for scripts that must not open a second pool). */
export function getPool(): Pool {
  return getHostedPgPool();
}

export function getHostedPgPool(): Pool {
  if (!databaseUrl) {
    throw new DatabaseConfigError("DATABASE_URL is not set");
  }
  const report = inspectDatabaseUrl(databaseUrl);
  if (!report.protocolOk || !report.parseOk || report.placeholderHost) {
    throw new DatabaseConfigError("DATABASE_URL is not a usable Postgres URL");
  }
  if (globalRef.__pgPool__) return globalRef.__pgPool__;

  pgTypes.setTypeParser(OID_INT8, Number);
  pgTypes.setTypeParser(OID_DATE, identity);
  pgTypes.setTypeParser(OID_INTERVAL, identity);

  const local = localDevelopment();
  let pool: Pool;
  try {
    const { connectionString, ssl, poolerMode } = pgConnectionOptions(databaseUrl);
    // Each Vercel function instance owns its own pool. Against the Supabase
    // session pooler (:5432) every pooled client pins a server slot, so a few
    // warm instances x 10 exhaust the pooler and new connects queue until they
    // time out. Keep serverless pools small; transaction mode (:6543) can go wider.
    const serverless = Boolean(process.env.VERCEL);
    const max = local ? 2 : serverless ? (poolerMode === "transaction" ? 5 : 3) : 10;
    pool = new Pool({
    connectionString,
    ssl,
    max,
    keepAlive: true,
    idleTimeoutMillis: local ? 5_000 : serverless ? 10_000 : 30_000,
    connectionTimeoutMillis: local ? 12_000 : 8_000,
    // A wedged pooler socket must fail, not hang forever. Just above the
    // 120s statement_timeout that withTransaction grants bulk imports.
    query_timeout: 125_000,
    allowExitOnIdle: local || serverless,
  });
  } catch (err) {
    throw err instanceof DatabaseConfigError
      ? err
      : new DatabaseConfigError("DATABASE_URL could not open a Postgres pool");
  }
  // A reset from the pooler emits `error` on an idle client. Without a
  // listener Node treats that as fatal and exits the dev server.
  pool.on("error", (err) => {
    console.error("[db] connection dropped", err instanceof Error ? err.message : err);
  });
  pool.on("connect", (client) => {
    client.on("error", (err) => {
      console.error("[db] connection dropped", err instanceof Error ? err.message : err);
    });
  });
  globalRef.__pgPool__ = pool;
  return pool;
}

function createNeonSql(): Promise<Sql> {
  globalRef.__pgSqlPromise__ ??= (async () => {
    // Regular Postgres driver: node-postgres (`pg`) — works directly with Neon's
    // pooled endpoint. One shared pool per process (also used by Better Auth).
    const pool = getHostedPgPool();
    return toSql(async <T>(text: string, params: unknown[]) =>
      withDbRetry(async () => {
        try {
          const res = await pool.query(text, params);
          return res.rows as T[];
        } catch (err) {
          if (deferHostedDatabase(err)) {
            throw new DatabaseConfigError("Hosted Postgres is unreachable");
          }
          throw err;
        }
      }),
    );
  })().catch((err) => {
    globalRef.__pgSqlPromise__ = undefined;
    throw err;
  });
  return globalRef.__pgSqlPromise__;
}

/** PGLite asks the engine for a 2GB block. On an 8GB machine that reservation
 *  starves the dev server. Cap it at 256MB before the database module loads. */
function capDatabaseMemory() {
  const Memory = WebAssembly.Memory;
  if ((Memory as { capped?: boolean }).capped) return;
  const maxPages = 4096;
  function CappedMemory(this: WebAssembly.Memory, descriptor: WebAssembly.MemoryDescriptor) {
    const maximum = Math.min(descriptor.maximum ?? maxPages, maxPages);
    const initial = Math.min(descriptor.initial, maximum);
    return new Memory({ ...descriptor, initial, maximum });
  }
  CappedMemory.prototype = Memory.prototype;
  Object.setPrototypeOf(CappedMemory, Memory);
  (CappedMemory as { capped?: boolean }).capped = true;
  WebAssembly.Memory = CappedMemory as unknown as typeof WebAssembly.Memory;
}

async function createPgliteSql(): Promise<Sql> {
  // Embedded Postgres, imported on demand so it never loads on the Neon path.
  // One in-memory instance per process, shared across HMR module instances, so
  // data survives source edits (it resets on dev-server restart).
  globalRef.__pgliteInstance__ ??= (async () => {
    capDatabaseMemory();
    const { PGlite } = await import("@electric-sql/pglite");
    const pg = new PGlite({
      parsers: {
        [OID_INT8]: Number,
        [OID_DATE]: identity,
        [OID_INTERVAL]: identity,
      },
    });
    await pg.waitReady;
    await pg.exec(
      "create table if not exists _migrations (name text primary key, applied_at timestamptz not null default now())",
    );
    return pg;
  })().catch((err) => {
    globalRef.__pgliteInstance__ = undefined;
    throw err;
  });
  const pg = await globalRef.__pgliteInstance__;

  // Apply migrations/ (the single schema source, including open trades) so preview matches production.
  // SQL is read from disk next to the process (process.cwd()/migrations), the
  // same files hosted Postgres applies. readdir does not descend, so the opt-in
  // auth schema under migrations/auth/ stays out. Runs once per module instance
  // — so an HMR reload after adding a migration file applies it live — with
  // passes serialized on a global chain so concurrent callers never
  // double-apply.
  const migrate = async (): Promise<void> => {
    const migrations = diskMigrationSources();
    const doneRows = await pg.query<{ name: string }>(
      "select name from _migrations",
    );
    const done = doneRows.rows.map((r) => r.name);
    for (const { name, path } of pendingMigrations(Object.keys(migrations), done)) {
      // Apply + record atomically (parity with scripts/migrate.mjs) so a failed
      // statement can't leave a file half-applied but untracked.
      await pg.transaction(async (tx) => {
        await tx.exec(migrations[path]);
        await tx.query(
          "insert into _migrations (name) values ($1) on conflict (name) do nothing",
          [name],
        );
      });
    }
  };
  const pass = (globalRef.__pgliteMigrateChain__ ?? Promise.resolve())
    .catch(() => undefined) // an earlier failed pass must not wedge the chain
    .then(migrate);
  globalRef.__pgliteMigrateChain__ = pass;
  await pass;

  return toSql(async <T>(text: string, params: unknown[]) => {
    const result = await pg.query<T>(text, params);
    return result.rows;
  });
}

/**
 * Local development stand-in used only after the hosted database has already
 * refused a connection. Reads come back empty so route loaders can render.
 * The assistant studio keeps its own browser storage and does not need these rows.
 */
function localFallbackSql(): Sql {
  if (!globalRef.__pgOfflineWarned__) {
    globalRef.__pgOfflineWarned__ = true;
    console.warn(
      "[db] Hosted Postgres is not accepting connections. Local development is running without it.",
    );
  }
  return toSql(async () => []);
}

function buildPhaseStubSql(): Sql {
  return toSql(async () => []);
}

async function createSql(): Promise<Sql> {
  if (typeof window !== "undefined") {
    throw new Error(
      "@/lib/db is server-only — call getSql() from a createServerFn handler " +
        "or a server route loader, never from client code.",
    );
  }
  if (isNextProductionBuild()) {
    return buildPhaseStubSql();
  }
  if (dbSource === "neon") {
    try {
      await migratePostgresOnce();
      if (globalRef.__pgHostDeferred__) return localFallbackSql();
      return await createNeonSql();
    } catch (err) {
      if (!deferHostedDatabase(err)) throw err;
      return localFallbackSql();
    }
  }
  return createPgliteSql();
}

/**
 * Run `fn` on one connection inside a transaction.
 *
 * Postgres checks a client out of the pool, raises the statement timeout for
 * that transaction only, then commits or rolls back before the client goes
 * back. PGLite uses its own transaction. Bulk lead import uses this so a
 * 1,000-row stage, promote, and cleanup succeed or fail together.
 */
export async function withTransaction<T>(fn: (sql: Sql) => Promise<T>): Promise<T> {
  if (dbSource === "neon") {
    const sql = await getSql();
    if (globalRef.__pgHostDeferred__) return fn(sql);
    const pool = globalRef.__pgPool__;
    if (!pool) throw new Error("Postgres pool is not ready");
    const client = await withDbRetry(() => pool.connect());
    try {
      await client.query("BEGIN");
      await client.query("SET LOCAL statement_timeout = '120s'");
      const sql = toSql(async <TRow>(text: string, params: unknown[]) => {
        const res = await client.query(text, params);
        return res.rows as TRow[];
      });
      const result = await fn(sql);
      await client.query("COMMIT");
      return result;
    } catch (err) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // Keep the original error if the connection already died.
      }
      throw err;
    } finally {
      client.release();
    }
  }
  const pg = await getPglite();
  return pg.transaction(async (tx) => {
    const sql = toSql(async <TRow>(text: string, params: unknown[]) => {
      const result = await tx.query<TRow>(text, params);
      return result.rows;
    });
    return fn(sql);
  });
}

/**
 * Get the shared, **server-only** SQL client. Postgres at `DATABASE_URL` when
 * that variable is set, otherwise the in-memory fallback. Memoized — safe to
 * call per request. On Postgres, pending migrations finish before the first query.
 *
 * Schema comes from `migrations/*.sql`, auto-applied before the first query on
 * both backends — define tables there, never inline in server functions.
 */
export function getSql(): Promise<Sql> {
  clearHostedDeferralForRetry();
  sqlPromise ??= createSql().catch((err) => {
    sqlPromise = null; // don't memoize failures — let the next call retry
    throw err;
  });
  return sqlPromise;
}

/** True when hosted Postgres was deferred and queries return empty rows (local dev only). */
export function isHostedDatabaseDeferred(): boolean {
  return Boolean(globalRef.__pgHostDeferred__);
}

/**
 * Master desk / dataset routes must not treat offline fallback as real zeros.
 * Fails fast with 503 — restart `npm run dev` after Postgres is reachable again.
 */
export async function assertHostedDatabaseLive(): Promise<void> {
  if (dbSource !== "neon") return;
  await getSql();
  if (!globalRef.__pgHostDeferred__) return;
  const { SessionProbeError, DB_UNAVAILABLE_CODE } = await import("@/lib/auth/desk-budget");
  throw new SessionProbeError(
    DB_UNAVAILABLE_CODE,
    "Hosted Postgres is not accepting connections. Check DATABASE_URL, VPN, and Supabase pooler status, then restart npm run dev and retry.",
  );
}

/**
 * The shared PGLite instance (preview only), with `migrations/*.sql` applied.
 * Lets Better Auth persist to the SAME embedded DB as app data in preview (via a
 * Kysely dialect). Throws when `DATABASE_URL` is set (that path uses Neon).
 */
export async function getPglite(): Promise<import("@electric-sql/pglite").PGlite> {
  if (dbSource !== "pglite") {
    throw new Error("getPglite() is only available on the PGLite fallback (no DATABASE_URL)");
  }
  await getSql();
  const pg = await globalRef.__pgliteInstance__;
  if (!pg) throw new Error("PGLite instance failed to initialize");
  return pg;
}

/**
 * Finish DB bootstrap before the server handles traffic.
 *
 * - **Postgres** (`DATABASE_URL`): apply pending migrations before queries.
 *   Existing lead, shop, and nurture rows stay put across restarts. In local
 *   development, a connection failure is logged and the server keeps running.
 *   Queries return no rows until the process restarts and the hosted database
 *   accepts connections again. Browser storage still holds the assistant.
 * - **PGLite** (no `DATABASE_URL`): open the in-memory DB and apply the same
 *   files. That database is empty again after the process exits.
 *
 * Vite `configureServer` awaits this at dev startup; production imports of this
 * module kick it off immediately (see bottom of file).
 */
export function ensureDbReady(): Promise<void> {
  if (isNextProductionBuild()) return Promise.resolve();
  if (dbSource === "neon") return migratePostgresOnce();
  return getSql().then(() => undefined);
}

// Server-only eager start: kick PGLite bootstrap as soon as this module loads in
// Node. Client bundles never hit this path (`getSql` throws in the browser).
const globalBoot = globalThis as typeof globalThis & {
  __pgBootstrapPromise__?: Promise<void>;
};
if (typeof window === "undefined" && !isNextProductionBuild()) {
  console.info(
    dbSource === "neon"
      ? "[db] postgres via DATABASE_URL"
      : "[db] in-memory postgres — DATABASE_URL is unset, so rows reset when this process stops",
  );
  globalBoot.__pgBootstrapPromise__ ??= ensureDbReady().catch((err) => {
    if (deferHostedDatabase(err)) return;
    globalBoot.__pgBootstrapPromise__ = undefined;
    console.error("[db] bootstrap failed");
    deferHostedDatabase(new DatabaseConfigError("Database bootstrap failed"));
  });
}
