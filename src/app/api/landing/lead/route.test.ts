import assert from "node:assert/strict";
import test from "node:test";
import { GET } from "./route.ts";

test("unknown landing slug returns the default plumbing preview", async () => {
  const response = await GET(
    new Request("http://localhost/api/landing/lead?slug=test-plumbing"),
  );
  const body = (await response.json()) as {
    ok: boolean;
    lead?: { slug: string; trade: string; licenseVerified: boolean };
  };

  assert.equal(response.status, 200);
  assert.equal(body.ok, true);
  assert.deepEqual(body.lead, {
    id: "",
    slug: "test-plumbing",
    businessName: "",
    phone: "",
    email: "",
    city: "",
    trade: "plumbing",
    licenseVerified: false,
  });
});
