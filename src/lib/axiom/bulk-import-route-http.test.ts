import assert from "node:assert/strict";
import test from "node:test";
import {
  bulkImportRouteError,
  bulkImportRouteErrorMetaAsync,
} from "./bulk-import-route-http.ts";

const STAGING_MSG =
  "Lead staging is not ready. Apply the latest database migration, then import again.";

test("bulkImportRouteError maps staging failure to 422 with real message", async () => {
  const meta = await bulkImportRouteErrorMetaAsync(new Error(STAGING_MSG));
  assert.equal(meta.status, 422);
  assert.match(meta.error, /Lead staging is not ready/);
  assert.notEqual(meta.status, 503);
});

test("bulkImportRouteError keeps generic internal failures at 500 not 503", async () => {
  const res = bulkImportRouteError(new Error("ECONNREFUSED postgres"));
  assert.equal(res.status, 500);
  const body = (await res.json()) as { error: string };
  assert.equal(body.error, "Could not import that list");
});

test("bulkImportRouteError returns 403 for Forbidden", async () => {
  const meta = await bulkImportRouteErrorMetaAsync(new Error("Forbidden"));
  assert.equal(meta.status, 403);
  assert.equal(meta.error, "Forbidden");
});