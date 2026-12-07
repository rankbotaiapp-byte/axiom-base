/** Live Meta/GBP publish is decoupled from OUTREACH_MODE — opt in with SOCIAL_PUBLISH_MODE=live. */

export type SocialPublishMode = "simulation" | "live";

export function parseSocialPublishMode(value: string | undefined | null): SocialPublishMode {
  return value?.trim().toLowerCase() === "live" ? "live" : "simulation";
}

export type OutboundEngineArmed = {
  cronEnabled: boolean;
  paused: boolean;
};

/** SOCIAL_PUBLISH_MODE=live plus master engine armed (cron on, not paused). */
export function socialLivePublishAllowed(
  socialMode: SocialPublishMode,
  engine: OutboundEngineArmed | null | undefined,
): boolean {
  if (socialMode !== "live") return false;
  if (!engine) return false;
  return engine.cronEnabled === true && engine.paused !== true;
}