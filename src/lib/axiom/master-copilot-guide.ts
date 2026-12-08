/** Plain-English captions when Guide Mode is ON on `/master`. */

import { AUTOPILOT_SWITCH_META, type AutopilotSwitchKey } from "@/lib/axiom/autopilot-switches";

export const MASTER_GUIDE_SECTION: Record<string, string> = {
  "autopilot-switches-card":
    "Fleet feature switches — turn ON only when you are ready for that automation to run live on every attached shop.",
  "zernio-guardrails-card":
    "Cash-settled social guardrails — keep OFF until at least one tenant has paid $150+/mo; then turn ON together for profile connect + publish.",
  "zernio-max-tenants":
    "Caps how many funded tenants may use live Zernio social at once — raise when you intentionally onboard more paying shops.",
  "master-session-attach":
    "Cryptographic desk lock — attach before any live toggle, copilot permission, or verify action will write.",
  "action-queue-panel":
    "Human-in-the-loop approvals — nothing publishes to social or ads until you approve here.",
  "stripe-trials-panel":
    "$1 unlock trials vs funded billing — reconcile Stripe before flipping Zernio ON.",
  "margin-protection-vendors":
    "Vendor runway — Twilio, Replicate, and API spend vs trial revenue; top up or pause non-essential autopilot.",
};

const AUTOPILOT_SWITCH_GUIDE: Record<AutopilotSwitchKey, string> = {
  axiom_brand_autopilot:
    "Turn ON when rankbot/Axiom-owned social posts should run; turn OFF to pause brand posts while keeping tenant booking flows live.",
  collage_auto_crop:
    "Turn ON when Studio should auto-crop niche collage sheets; turn OFF to stop GPU/credit spend on collage staging.",
  concierge_widget:
    "Turn ON so landing and storefront visitors get the high-intent helper; turn OFF only during a deliberate UX freeze.",
  exit_intent_checkin:
    "Turn ON for one respectful pre-bounce prompt per visit; turn OFF if you are A/B testing without exit prompts.",
  emergency_photo_triage:
    "Keep ON for live upload → safety steps → book flows; only turn OFF during maintenance (never during active contractor campaigns).",
};

for (const row of AUTOPILOT_SWITCH_META) {
  MASTER_GUIDE_SECTION[`autopilot-switch-${row.key}`] = AUTOPILOT_SWITCH_GUIDE[row.key];
}

export function guideCaptionForTarget(targetControlId: string): string | undefined {
  return MASTER_GUIDE_SECTION[targetControlId];
}

export function guideCaptionForSwitch(key: AutopilotSwitchKey): string {
  return AUTOPILOT_SWITCH_GUIDE[key];
}