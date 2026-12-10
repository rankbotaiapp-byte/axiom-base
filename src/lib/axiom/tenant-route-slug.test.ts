import assert from "node:assert/strict";
import test from "node:test";
import { cleanTenantRouteSlug, isPlaceholderTenantRouteParam } from "./tenant-route-slug.ts";

test("placeholder tenant route params are rejected", () => {
  assert.equal(isPlaceholderTenantRouteParam("[slug]"), true);
  assert.equal(isPlaceholderTenantRouteParam("%5Bslug%5D"), true);
  assert.equal(isPlaceholderTenantRouteParam("acme-%5Bslug%5D"), true);
  assert.equal(cleanTenantRouteSlug("[slug]"), null);
  assert.equal(cleanTenantRouteSlug("slug"), null);
});

test("valid tenant slugs normalize", () => {
  assert.equal(isPlaceholderTenantRouteParam("acme-plumbing"), false);
  assert.equal(cleanTenantRouteSlug("Acme-Plumbing"), "acme-plumbing");
});