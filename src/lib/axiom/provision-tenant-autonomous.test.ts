import assert from "node:assert/strict";
import test from "node:test";
import {
  autonomousProvisionEventId,
  launchPathAfterProvision,
  parseCheckoutProvisionMeta,
} from "./provision-tenant-autonomous.ts";
import { shopLaunchWizardHref } from "./launch-wizard.ts";

test("autonomous provision event id is stable per Stripe session", () => {
  const a = autonomousProvisionEventId("cs_test_123abc");
  const b = autonomousProvisionEventId("cs_test_123abc");
  assert.equal(a, b);
  assert.ok(a.startsWith("autoprov_"));
});

test("parseCheckoutProvisionMeta maps storefront unlock metadata", () => {
  const meta = parseCheckoutProvisionMeta(
    {
      kind: "storefront_unlock",
      shop_slug: "stedfast-plumbing",
      business_name: "Stedfast Plumbing",
      niche: "plumbing",
      city: "Grants Pass",
      phone: "+15415550100",
    },
    "",
  );
  assert.equal(meta.shopSlug, "stedfast-plumbing");
  assert.equal(meta.niche, "plumbing");
});

test("launch path after provision opens tenant wizard", () => {
  const path = launchPathAfterProvision("demo-shop", "cs_live_demo_session");
  assert.equal(
    path,
    shopLaunchWizardHref("demo-shop", { sessionId: "cs_live_demo_session" }),
  );
});