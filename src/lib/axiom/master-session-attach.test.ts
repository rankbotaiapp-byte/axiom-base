import assert from "node:assert/strict";
import test from "node:test";

const KEY = "test-master-key-0123456789abcdef";
process.env.MASTER_ADMIN_BYPASS_KEY = KEY;
delete process.env.VERCEL;
delete process.env.VERCEL_ENV;
const env = process.env as Record<string, string | undefined>;

function req(url: string, headers: Record<string, string> = {}) {
  return new Request(url, { headers });
}

test("localhost dev auto-attach: loopback only, never production", async () => {
  const { localAutoAttachAllowed } = await import("./master-bypass.server.ts");
  const prev = env.NODE_ENV;
  try {
    env.NODE_ENV = "development";
    assert.ok(localAutoAttachAllowed(req("http://localhost:3000/api/master/session", { host: "localhost:3000" })));
    assert.ok(localAutoAttachAllowed(req("http://127.0.0.1:3000/x", { host: "127.0.0.1:3000", "x-forwarded-for": "::1" })));
    // LAN client spoofing Host: localhost
    assert.ok(!localAutoAttachAllowed(req("http://localhost:3000/x", { host: "localhost:3000", "x-forwarded-for": "192.168.1.20" })));
    assert.ok(!localAutoAttachAllowed(req("https://rankbotapp.com/x", { host: "rankbotapp.com" })));
    env.MASTER_LOCAL_AUTO_ATTACH = "0";
    assert.ok(!localAutoAttachAllowed(req("http://localhost:3000/x", { host: "localhost:3000" })));
    delete env.MASTER_LOCAL_AUTO_ATTACH;
    env.VERCEL_ENV = "preview";
    assert.ok(!localAutoAttachAllowed(req("http://localhost:3000/x", { host: "localhost:3000" })));
    delete env.VERCEL_ENV;
    env.NODE_ENV = "production";
    assert.ok(!localAutoAttachAllowed(req("http://localhost:3000/x", { host: "localhost:3000" })));
  } finally {
    env.NODE_ENV = prev;
  }
});

test("GET resolves Bearer and x-master-key without touching the database", async () => {
  const prev = env.NODE_ENV;
  const prevDb = env.DATABASE_URL;
  env.DATABASE_URL = "postgres://u:p@db.example.com:5432/x";
  try {
    env.NODE_ENV = "production";
    const { resolveMasterSessionGet } = await import("./master-session.server.ts");
    const bearer = await resolveMasterSessionGet(
      req("https://rankbotapp.com/api/master/session", {
        host: "rankbotapp.com",
        authorization: `Bearer ${KEY}`,
      }),
    );
    const bearerBody = await bearer.json();
    assert.equal(bearerBody.attached, true);
    assert.equal(bearerBody.bypass, true);

    const header = await resolveMasterSessionGet(
      req("https://rankbotapp.com/api/master/session", { host: "rankbotapp.com", "x-master-key": KEY }),
    );
    assert.equal((await header.json()).bypass, true);
  } finally {
    env.NODE_ENV = prev;
    env.DATABASE_URL = prevDb;
  }
});

test("GET resolves a signed cookie and localhost without touching the database", async () => {
  const prev = env.NODE_ENV;
  const prevDb = env.DATABASE_URL;
  env.DATABASE_URL = "postgres://u:p@db.example.com:5432/x"; // unusable: any DB call would fail
  try {
    env.NODE_ENV = "development";
    const { resolveMasterSessionGet } = await import("./master-session.server.ts");
    const local = await resolveMasterSessionGet(req("http://localhost:3000/api/master/session", { host: "localhost:3000" }));
    const localBody = await local.json();
    assert.equal(localBody.attached, true);
    assert.equal(localBody.auto, "localhost");
    const setCookie = local.headers.get("set-cookie") ?? "";
    assert.match(setCookie, /axiom_master=v1\.\d+\./);
    assert.match(setCookie, /HttpOnly/i);
    assert.match(setCookie, /Max-Age=7776000/);
    assert.ok(!setCookie.includes(KEY), "raw key never goes into the cookie");

    env.NODE_ENV = "production";
    const token = /axiom_master=([^;]+)/.exec(setCookie)?.[1] ?? "";
    const prod = await resolveMasterSessionGet(
      req("https://rankbotapp.com/api/master/session", { host: "rankbotapp.com", cookie: `axiom_master=${token}` }),
    );
    assert.equal((await prod.json()).attached, true);
  } finally {
    env.NODE_ENV = prev;
    env.DATABASE_URL = prevDb;
  }
});

test("POST unlock sets a 90-day HttpOnly pass; wrong key is 401", async () => {
  const prev = env.NODE_ENV;
  env.NODE_ENV = "production";
  const { POST } = await import("../../app/api/master/session/route.ts");
  try {
  const ok = await POST(
    new Request("https://rankbotapp.com/api/master/session", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-proto": "https" },
      body: JSON.stringify({ key: KEY, unlock: true }),
    }),
  );
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { ok: true });
  const cookie = ok.headers.get("set-cookie") ?? "";
  assert.match(cookie, /Max-Age=7776000/);
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /Secure/i);
  const bad = await POST(
    new Request("https://rankbotapp.com/api/master/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ key: "wrong-key-wrong-key-wrong", unlock: true }),
    }),
  );
  assert.equal(bad.status, 401);
  } finally {
    env.NODE_ENV = prev;
  }
});

test("DELETE clears the master session cookie", async () => {
  const { POST, DELETE } = await import("../../app/api/master/session/route.ts");
  const ok = await POST(
    new Request("https://rankbotapp.com/api/master/session", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-proto": "https" },
      body: JSON.stringify({ key: KEY }),
    }),
  );
  assert.equal(ok.status, 200);
  const cleared = await DELETE(
    new Request("https://rankbotapp.com/api/master/session", {
      method: "DELETE",
      headers: { "x-forwarded-proto": "https" },
    }),
  );
  assert.equal(cleared.status, 200);
  const cookie = cleared.headers.get("set-cookie") ?? "";
  assert.match(cookie, /axiom_master=;/);
  assert.match(cookie, /Max-Age=0/);
});
