export type SocialBillingStatus = "trial_locked" | "funded" | "past_due" | "paused";

export type TenantSocialGate = {
  slug: string;
  socialAutopilotEnabled: boolean;
  socialBillingStatus: SocialBillingStatus;
  zernioProfileIds: string[];
  socialMaxProfiles: number;
  socialMonthlyPostQuota: number;
  socialPostsUsedThisCycle: number;
};

export type PlatformGuardrails = {
  allowNewZernioProfiles: boolean;
  allowOutboundSocialPublish: boolean;
  maxFundedSocialTenants: number;
};

export const DEFAULT_PLATFORM_GUARDRAILS: PlatformGuardrails = {
  allowNewZernioProfiles: false,
  allowOutboundSocialPublish: false,
  maxFundedSocialTenants: 5,
};

export type ZernioGuardReason =
  | "platform_profiles_off"
  | "platform_publish_off"
  | "tenant_not_funded"
  | "tenant_autopilot_disabled"
  | "profile_cap"
  | "post_quota"
  | "profile_not_owned"
  | "funded_tenant_cap";

export type ZernioGuardResult = { allow: true } | { allow: false; reason: ZernioGuardReason; message: string };

export function parseZernioProfileIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((id): id is string => typeof id === "string" && id.length > 0);
}

export function tenantSocialFunded(tenant: Pick<TenantSocialGate, "socialAutopilotEnabled" | "socialBillingStatus">): boolean {
  return tenant.socialAutopilotEnabled === true && tenant.socialBillingStatus === "funded";
}

export function evaluateZernioProfileConnect(input: {
  tenant: TenantSocialGate;
  guardrails: PlatformGuardrails;
  fundedTenantCount: number;
}): ZernioGuardResult {
  if (!input.guardrails.allowNewZernioProfiles) {
    return {
      allow: false,
      reason: "platform_profiles_off",
      message: "Platform guardrail: new Zernio profiles are disabled on the master desk.",
    };
  }
  if (!tenantSocialFunded(input.tenant)) {
    return {
      allow: false,
      reason: "tenant_not_funded",
      message: "Social Autopilot unlocks after your $150/mo or lifetime plan payment settles — not during the $1 trial.",
    };
  }
  if (input.fundedTenantCount >= input.guardrails.maxFundedSocialTenants) {
    return {
      allow: false,
      reason: "funded_tenant_cap",
      message: "Platform funded-tenant cap reached — contact Axiom support.",
    };
  }
  if (input.tenant.zernioProfileIds.length >= input.tenant.socialMaxProfiles) {
    return {
      allow: false,
      reason: "profile_cap",
      message: `This shop already has the maximum of ${input.tenant.socialMaxProfiles} Zernio profiles.`,
    };
  }
  return { allow: true };
}

export function evaluateZernioPublish(input: {
  tenant: TenantSocialGate;
  guardrails: PlatformGuardrails;
  profileId: string;
}): ZernioGuardResult {
  if (!input.guardrails.allowOutboundSocialPublish) {
    return {
      allow: false,
      reason: "platform_publish_off",
      message: "Platform guardrail: outbound social publishing is disabled on the master desk.",
    };
  }
  if (!tenantSocialFunded(input.tenant)) {
    return {
      allow: false,
      reason: "tenant_not_funded",
      message: "Publishing is locked until subscription revenue settles ($150/mo or lifetime).",
    };
  }
  if (!input.tenant.socialAutopilotEnabled) {
    return {
      allow: false,
      reason: "tenant_autopilot_disabled",
      message: "Social Autopilot is not enabled for this tenant.",
    };
  }
  if (input.tenant.socialPostsUsedThisCycle >= input.tenant.socialMonthlyPostQuota) {
    return {
      allow: false,
      reason: "post_quota",
      message: `Monthly post quota reached (${input.tenant.socialMonthlyPostQuota} posts).`,
    };
  }
  if (!input.tenant.zernioProfileIds.includes(input.profileId)) {
    return {
      allow: false,
      reason: "profile_not_owned",
      message: "That Zernio profile is not linked to this tenant.",
    };
  }
  return { allow: true };
}

/** Stripe invoice.paid cents: $1 trials stay locked; $150+ (or lifetime) funds social autopilot. */
export function socialBillingPatchForInvoicePaid(amountPaidCents: number): {
  social_autopilot_enabled: boolean;
  social_billing_status: SocialBillingStatus;
  social_posts_used_this_cycle: number;
} | null {
  if (amountPaidCents === 100) {
    return {
      social_autopilot_enabled: false,
      social_billing_status: "trial_locked",
      social_posts_used_this_cycle: 0,
    };
  }
  if (amountPaidCents >= 15000) {
    return {
      social_autopilot_enabled: true,
      social_billing_status: "funded",
      social_posts_used_this_cycle: 0,
    };
  }
  return null;
}