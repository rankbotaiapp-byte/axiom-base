import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  customDomainTarget,
  detectRegistrarFromNs,
  middlewareRewritePath,
  sanitizeTenantSlug,
  TENANT_SLUG_RESERVED,
} from "./custom-domain.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");

test("slug sanitization and reserved routes", () => {
  const ok = sanitizeTenantSlug("Brooks_Plumbing!!");
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.slug, "brooks-plumbing");
  assert.equal(sanitizeTenantSlug("ab").ok, false);
  assert.equal(TENANT_SLUG_RESERVED.has("master"), true);
  const reserved = sanitizeTenantSlug("master");
  assert.equal(reserved.ok, false);
});

test("previous slug redirect helper is wired on tenant page", () => {
  const page = readFileSync(join(root, "src/app/t/[slug]/page.tsx"), "utf8");
  assert.match(page, /resolveCanonicalSlugFromAlias/);
  assert.match(page, /permanentRedirect/);
});

test("registrar NS detection maps common providers", () => {
  const gd = detectRegistrarFromNs(["ns1.domaincontrol.com"], "brooksplumbing.com");
  assert.equal(gd.registrar, "godaddy");
  const cf = detectRegistrarFromNs(["ada.ns.cloudflare.com"], "brooksplumbing.com");
  assert.equal(cf.registrar, "cloudflare");
});

test("middleware hostname rewrite paths", () => {
  assert.equal(middlewareRewritePath("/", "brooks-plumbing"), "/t/brooks-plumbing");
  assert.equal(middlewareRewritePath("/t/brooks-plumbing/book", "brooks-plumbing"), null);
  assert.equal(middlewareRewritePath("/t/old-slug/extra", "brooks-plumbing"), "/t/brooks-plumbing/extra");
});

test("custom domain target modes prefix book. or www.", () => {
  assert.equal(customDomainTarget("booking_subdomain", "brooksplumbing.com"), "book.brooksplumbing.com");
  assert.equal(customDomainTarget("main_website", "brooksplumbing.com"), "www.brooksplumbing.com");
});

test("middleware exports host lookup against custom_domain", () => {
  const mw = readFileSync(join(root, "src/middleware.ts"), "utf8");
  assert.match(mw, /custom_domain=eq/);
  assert.match(mw, /middlewareRewritePath/);
});