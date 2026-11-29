/**
 * Remote smoke against a Vercel URL. Names/shape only — never logs secrets.
 * Optional: VERCEL_AUTOMATION_BYPASS_SECRET or VERCEL_PROTECTION_BYPASS.
 */
import { config } from "dotenv";
config({ path: ".env.local" });
config({ path: ".env" });

const base = (process.env.E2E_BASE_URL || process.env.VERIFY_BASE_URL || "").replace(/\/$/, "");
if (!base) {
  console.error("Set E2E_BASE_URL to the deployment origin");
  process.exit(1);
}

const bypass =
  process.env.VERCEL_AUTOMATION_BYPASS_SECRET?.trim() ||
  process.env.VERCEL_PROTECTION_BYPASS?.trim() ||
  "";

function headers(extra = {}) {
  const h = { ...extra };
  if (bypass) h["x-vercel-protection-bypass"] = bypass;
  return h;
}

function shape(parsed) {
  if (parsed == null) return { kind: "null" };
  if (typeof parsed !== "object") return { kind: typeof parsed };
  return {
    kind: "object",
    keys: Object.keys(parsed),
    session: parsed.session === null ? "null" : typeof parsed.session,
    user: parsed.user === null ? "null" : typeof parsed.user,
    code: typeof parsed.code === "string" ? parsed.code : typeof parsed.code,
    error: typeof parsed.error,
    attached: typeof parsed.attached,
    access: typeof parsed.access,
  };
}

async function probe(path, opts = {}) {
  const url = `${base}${path}`;
  const res = await fetch(url, {
    ...opts,
    redirect: "manual",
    headers: headers(opts.headers),
    signal: AbortSignal.timeout(20_000),
  });
  const text = await res.text();
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = undefined;
  }
  const row = {
    path,
    method: opts.method || "GET",
    status: res.status,
    contentType: res.headers.get("content-type"),
    protection:
      res.status === 401 && /vercel|authentication required/i.test(text)
        ? "likely"
        : res.headers.get("x-vercel-protection-bypass")
          ? "header-echo"
          : "none-detected",
    parseOk: parsed !== undefined,
    bytes: Buffer.byteLength(text),
    html: /text\/html/i.test(res.headers.get("content-type") || "") && parsed === undefined,
    shape: parsed === undefined ? null : shape(parsed),
  };
  console.log(JSON.stringify(row));
  return row;
}

const bypassConfigured = Boolean(bypass);
console.log(JSON.stringify({ baseHost: new URL(base).host, bypassConfigured }));

const getSession = await probe("/api/auth/get-session");
const masterGet = await probe("/api/master/session");
const badPost = await probe("/api/master/session", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ key: "not-the-bypass-key" }),
});
const home = await probe("/");

const okGetSession = getSession.status === 200 && getSession.parseOk;
const okMasterEmpty =
  masterGet.status === 200 &&
  masterGet.parseOk &&
  masterGet.shape?.session === "null" &&
  masterGet.shape?.user === "null";
const okBad = badPost.status === 401;
const okHome = home.status === 200 || home.status === 307 || home.status === 308;

console.log(
  JSON.stringify({
    summary: {
      bypassConfigured,
      getSession: okGetSession ? "PASS" : "FAIL",
      masterEmptySession: okMasterEmpty ? "PASS" : "FAIL",
      badBypass401: okBad ? "PASS" : "FAIL",
      home: okHome ? "PASS" : "FAIL",
      protectionLikely: [getSession, masterGet, home].some((r) => r.protection === "likely"),
    },
  }),
);

if (!okGetSession || !okMasterEmpty || !okBad) process.exitCode = 1;
