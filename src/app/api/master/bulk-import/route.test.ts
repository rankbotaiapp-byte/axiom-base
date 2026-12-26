import assert from "node:assert/strict";
import test from "node:test";
import { bulkImportRouteErrorMetaAsync } from "@/lib/axiom/bulk-import-route-http";

const STAGING_MSG =
  "Lead staging is not ready. Apply the latest database migration, then import again.";

test("bulk-import route maps staging errors to 422 (same handler as route.ts catch)", async () => {
  const meta = await bulkImportRouteErrorMetaAsync(new Error(STAGING_MSG));
  assert.equal(meta.status, 422);
  assert.equal(meta.error, STAGING_MSG);
  assert.notEqual(meta.status, 503);
});