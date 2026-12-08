import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_PLATFORM_GUARDRAILS,
  evaluateZernioProfileConnect,
  evaluateZernioPublish,
  socialBillingPatchForInvoicePaid,
  tenantSocialFunded,
} from "./zernio-guards";

const fundedTenant = {
  slug: "acme-plumbing",
  socialAutopilotEnabled: true,
  socialBillingStatus: "funded" as const,
  zernioProfileIds: ["prof_1"],
  socialMaxProfiles: 3,
  socialMonthlyPostQuota: 16,
  socialPostsUsedThisCycle: 0,
};

test("$1 trial invoices stay trial_locked; $150+ funds social autopilot", () => {
  assert.deepEqual(socialBillingPatchForInvoicePaid(100), {
    social_autopilot_enabled: false,
    social_billing_status: "trial_locked",
    social_posts_used_this_cycle: 0,
  });
  assert.deepEqual(socialBillingPatchForInvoicePaid(15000), {
    social_autopilot_enabled: true,
    social_billing_status: "funded",
    social_posts_used_this_cycle: 0,
  });
  assert.deepEqual(socialBillingPatchForInvoicePaid(150000), {
    social_autopilot_enabled: true,
    social_billing_status: "funded",
    social_posts_used_this_cycle: 0,
  });
  assert.equal(socialBillingPatchForInvoicePaid(999), null);
});

test("Zernio connect and publish respect platform + tenant guardrails", () => {
  assert.equal(tenantSocialFunded(fundedTenant), true);
  const trial = { ...fundedTenant, socialAutopilotEnabled: false, socialBillingStatus: "trial_locked" as const };
  assert.equal(
    evaluateZernioProfileConnect({
      tenant: trial,
      guardrails: { ...DEFAULT_PLATFORM_GUARDRAILS, allowNewZernioProfiles: true },
      fundedTenantCount: 0,
    }).allow,
    false,
  );
  assert.equal(
    evaluateZernioProfileConnect({
      tenant: fundedTenant,
      guardrails: DEFAULT_PLATFORM_GUARDRAILS,
      fundedTenantCount: 0,
    }).reason,
    "platform_profiles_off",
  );
  assert.equal(
    evaluateZernioPublish({
      tenant: fundedTenant,
      guardrails: { ...DEFAULT_PLATFORM_GUARDRAILS, allowOutboundSocialPublish: true },
      profileId: "prof_1",
    }).allow,
    true,
  );
  assert.equal(
    evaluateZernioPublish({
      tenant: { ...fundedTenant, socialPostsUsedThisCycle: 16 },
      guardrails: { ...DEFAULT_PLATFORM_GUARDRAILS, allowOutboundSocialPublish: true },
      profileId: "prof_1",
    }).reason,
    "post_quota",
  );
  assert.equal(
    evaluateZernioPublish({
      tenant: fundedTenant,
      guardrails: { ...DEFAULT_PLATFORM_GUARDRAILS, allowOutboundSocialPublish: true },
      profileId: "other",
    }).reason,
    "profile_not_owned",
  );
});