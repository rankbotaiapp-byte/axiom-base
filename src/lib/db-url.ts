/** Inspect DATABASE_URL without exposing credentials. */

export class DatabaseConfigError extends Error {
  readonly code = "DB_CONFIG";
  readonly status = 503;
  constructor(message = "Database is unavailable") {
    super(message);
    this.name = "DatabaseConfigError";
  }
}

export type DatabaseUrlInspection = {
  set: boolean;
  protocolOk: boolean;
  parseOk: boolean;
  placeholderHost: boolean;
  loopbackHost: boolean;
  cloudRisk: boolean;
};

const PLACEHOLDER_HOSTS = new Set(["db.example.com", "example.com", "your-db-host", "changeme"]);

function productionLike(): boolean {
  return process.env.NODE_ENV === "production" || Boolean(process.env.VERCEL);
}

export function inspectDatabaseUrl(
  raw: string | undefined | null,
  opts: { production?: boolean } = {},
): DatabaseUrlInspection {
  const value = String(raw ?? "").trim();
  const production = opts.production ?? productionLike();
  if (!value) {
    return {
      set: false,
      protocolOk: false,
      parseOk: false,
      placeholderHost: false,
      loopbackHost: false,
      cloudRisk: false,
    };
  }
  const protocolOk = /^postgres(ql)?:\/\//i.test(value);
  let hostname = "";
  let parseOk = false;
  try {
    const normalized = value.replace(/^postgres:\/\//i, "postgresql://");
    hostname = new URL(normalized).hostname.toLowerCase();
    parseOk = hostname.length > 0;
  } catch {
    parseOk = false;
  }
  const loopbackHost = hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
  const placeholderHost = PLACEHOLDER_HOSTS.has(hostname);
  return {
    set: true,
    protocolOk,
    parseOk,
    placeholderHost,
    loopbackHost,
    cloudRisk: production && (loopbackHost || placeholderHost || !protocolOk || !parseOk),
  };
}

export function databaseUrlUsable(raw: string | undefined | null): boolean {
  const report = inspectDatabaseUrl(raw, { production: false });
  return report.set && report.protocolOk && report.parseOk && !report.placeholderHost;
}

export function isDatabaseConfigFailure(err: unknown): boolean {
  return err instanceof DatabaseConfigError;
}

export type PgConnectionOptions = {
  connectionString: string;
  ssl?: { rejectUnauthorized: false };
  /** Supabase pooler transaction mode (port 6543) vs session mode (5432). */
  poolerMode: "transaction" | "session" | "direct";
};

/**
 * Normalize a Supabase/Neon URL for node-postgres.
 *
 * pg 8.x treats `sslmode=require` as `verify-full` unless `uselibpqcompat=true`
 * is present. Supabase's pooler chain is not in Node's trust store, so a plain
 * `?sslmode=require` URL fails every connect (SELF_SIGNED_CERT_IN_CHAIN) and the
 * desk returns 503. Give `require`/`prefer`/`no-verify` their libpq meaning:
 * encrypted, not CA-verified. `verify-ca`/`verify-full` are left untouched.
 */
export function pgConnectionOptions(raw: string): PgConnectionOptions {
  const value = String(raw ?? "").trim();
  let url: URL;
  try {
    url = new URL(value.replace(/^postgres:\/\//i, "postgresql://"));
  } catch {
    return { connectionString: value, poolerMode: "direct" };
  }
  const host = url.hostname.toLowerCase();
  const pooler = host.includes("pooler.supabase.com") || host.includes("pooler.");
  const poolerMode = pooler ? (url.port === "6543" ? "transaction" : "session") : "direct";
  const sslmode = (url.searchParams.get("sslmode") ?? "").toLowerCase();
  const compat = (url.searchParams.get("uselibpqcompat") ?? "").toLowerCase() === "true";
  if (compat || !["require", "prefer", "no-verify"].includes(sslmode)) {
    return { connectionString: value, poolerMode };
  }
  url.searchParams.delete("sslmode");
  return { connectionString: url.toString(), ssl: { rejectUnauthorized: false }, poolerMode };
}
