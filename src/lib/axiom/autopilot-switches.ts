/**
 * Runtime Autopilot feature switches — pure types, defaults, labels.
 */

export const AUTOPILOT_SWITCH_ROW_ID = "global";

export const AUTOPILOT_SWITCH_KEYS = [
  "axiom_brand_autopilot",
  "collage_auto_crop",
  "concierge_widget",
  "exit_intent_checkin",
  "emergency_photo_triage",
] as const;

export type AutopilotSwitchKey = (typeof AUTOPILOT_SWITCH_KEYS)[number];

export type AutopilotSwitches = Record<AutopilotSwitchKey, boolean>;

export const DEFAULT_AUTOPILOT_SWITCHES: AutopilotSwitches = {
  axiom_brand_autopilot: true,
  collage_auto_crop: true,
  concierge_widget: true,
  exit_intent_checkin: true,
  emergency_photo_triage: true,
};

export type AutopilotSwitchMeta = {
  key: AutopilotSwitchKey;
  label: string;
  hint: string;
};

export const AUTOPILOT_SWITCH_META: readonly AutopilotSwitchMeta[] = [
  {
    key: "axiom_brand_autopilot",
    label: "Axiom brand Autopilot",
    hint: "rankbotapp.com posts & connected social accounts",
  },
  {
    key: "collage_auto_crop",
    label: "Collage tile picker",
    hint: "8-niche 4×4 sheet crop & staging in Studio",
  },
  {
    key: "concierge_widget",
    label: "Concierge helper",
    hint: "Landing & /t/[slug] high-intent check-in",
  },
  {
    key: "exit_intent_checkin",
    label: "Exit-intent check-in",
    hint: "One respectful pre-bounce prompt per visit",
  },
  {
    key: "emergency_photo_triage",
    label: "Emergency photo triage",
    hint: "Upload → safety steps → book earliest slot",
  },
];

export function parseAutopilotSwitches(raw: unknown): AutopilotSwitches {
  const base = { ...DEFAULT_AUTOPILOT_SWITCHES };
  if (!raw || typeof raw !== "object") return base;
  const row = raw as Record<string, unknown>;
  for (const key of AUTOPILOT_SWITCH_KEYS) {
    if (typeof row[key] === "boolean") base[key] = row[key];
  }
  return base;
}

export function mergeAutopilotSwitches(
  current: AutopilotSwitches,
  patch: Partial<Record<AutopilotSwitchKey, boolean>>,
): AutopilotSwitches {
  const next = { ...current };
  for (const key of AUTOPILOT_SWITCH_KEYS) {
    if (typeof patch[key] === "boolean") next[key] = patch[key];
  }
  return next;
}

export function isAutopilotSwitchKey(raw: unknown): raw is AutopilotSwitchKey {
  return typeof raw === "string" && (AUTOPILOT_SWITCH_KEYS as readonly string[]).includes(raw);
}