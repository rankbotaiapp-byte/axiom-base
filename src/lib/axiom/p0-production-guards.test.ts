import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  parseSocialPublishMode,
  socialLivePublishAllowed,
} from "./social-publish-mode.ts";

const root = join(dirname(fileURLToPath(import.meta.url)));

test("P0-1: trickle drain path treats STOP/suppression as failed send without provider", async () => {
  const { destinationSuppressed } = await import("./outreach-suppression.server.ts");
  const sql = async () => [{ hit: 1 }];
  assert.equal(
    await destinationSuppressed(sql as never, {
      leadSlug: "ridge-plumbing",
      phone: "+15415550199",
      email: "",
    }),
    true,
  );
});

test("P0-1: drainOutreachQueue checks destinationSuppressed before deliverOutreachMessage", () => {
  const queue = readFileSync(join(root, "outreach-queue.server.ts"), "utf8");
  assert.match(queue, /outreach-suppression\.server/);
  const block = queue.slice(queue.indexOf("if (first)"), queue.indexOf("if (rest.length > 0)"));
  assert.match(block, /destinationSuppressed/);
  assert.match(block, /deliverOutreachMessage/);
  assert.ok(block.indexOf("destinationSuppressed") < block.indexOf("deliverOutreachMessage"));
  assert.match(block, /suppressed/);
});

test("P0-2: destinationSuppressed fails closed in live mode when lookup throws", async () => {
  const prev = process.env.OUTREACH_MODE;
  process.env.OUTREACH_MODE = "live";
  try {
    const { destinationSuppressed } = await import("./outreach-suppression.server.ts");
    const sql = async () => {
      throw new Error('relation "outreach_suppressions" does not exist');
    };
    const blocked = await destinationSuppressed(sql as never, {
      leadSlug: "acme-plumbing",
      phone: "+15415550100",
      email: "",
    });
    assert.equal(blocked, true);
  } finally {
    process.env.OUTREACH_MODE = prev;
  }
});

test("P0-2: destinationSuppressed fails closed in simulation when lookup throws", async () => {
  const prev = process.env.OUTREACH_MODE;
  process.env.OUTREACH_MODE = "simulation";
  try {
    const { destinationSuppressed } = await import("./outreach-suppression.server.ts");
    const sql = async () => {
      throw new Error('relation "outreach_suppressions" does not exist');
    };
    const blocked = await destinationSuppressed(sql as never, {
      leadSlug: "acme-plumbing",
      phone: "+15415550100",
      email: "",
    });
    assert.equal(blocked, true);
  } finally {
    process.env.OUTREACH_MODE = prev;
  }
});

test("P0-3: duplicate Stripe webhook paths do not fire unlock welcome SMS", () => {
  const payments = readFileSync(join(root, "payments.server.ts"), "utf8").replace(/^\uFEFF/, "");
  const checkoutActivate = readFileSync(join(root, "checkout-activate.server.ts"), "utf8").replace(/^\uFEFF/, "");
  const unlockBlock = payments.slice(
    payments.indexOf('meta.kind === "storefront_unlock"'),
    payments.indexOf('meta.kind === "territory"'),
  );
  assert.match(unlockBlock, /activateStorefrontUnlockCheckoutSession/);
  assert.match(unlockBlock, /sendSms:\s*durableClaim === "claimed"/);
  assert.doesNotMatch(
    payments,
    /durableClaim === "duplicate"[\s\S]{0,400}activateStorefrontUnlockCheckoutSession/,
  );
  assert.match(checkoutActivate, /claimedEvent/);
  assert.match(checkoutActivate, /welcome_sms_sent_at/);
  assert.match(payments, /StripeEventsUnavailableError/);
  assert.match(payments, /status: 503/);
});

test("P0-4: OUTREACH_MODE live alone does not enable social publish", () => {
  assert.equal(parseSocialPublishMode(undefined), "simulation");
  assert.equal(parseSocialPublishMode("live"), "live");
  assert.equal(
    socialLivePublishAllowed("simulation", { cronEnabled: true, paused: false }),
    false,
  );
  assert.equal(
    socialLivePublishAllowed("live", { cronEnabled: false, paused: false }),
    false,
  );
  assert.equal(
    socialLivePublishAllowed("live", { cronEnabled: true, paused: true }),
    false,
  );
  assert.equal(
    socialLivePublishAllowed("live", { cronEnabled: true, paused: false }),
    true,
  );
  const publish = readFileSync(join(root, "social-publish.server.ts"), "utf8");
  assert.match(publish, /SOCIAL_PUBLISH_MODE/);
  assert.match(publish, /socialLivePublishAllowed/);
  assert.doesNotMatch(
    publish,
    /publishQueuedSocialPosts[\s\S]{0,400}parseOutreachMode\(env\("OUTREACH_MODE"\)\) !== "live"/,
  );
  assert.match(publish, /parseSocialPublishMode\(env\("SOCIAL_PUBLISH_MODE"\)\)/);
});