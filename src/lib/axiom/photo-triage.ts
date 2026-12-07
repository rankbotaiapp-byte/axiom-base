/**
 * Photo emergency triage — pure schema + fallback copy when vision is offline.
 */

import { safetyStepsFor, type CrisisDiagnostic } from "./storefront-behavioral.ts";

export type PhotoTriageResult = {
  identification: string;
  safetySteps: string[];
  shutoffWarnings: string[];
  danger: boolean;
  diagnostic: CrisisDiagnostic;
  nicheHint: string;
};

export const PHOTO_TRIAGE_MAX_BYTES = 4_500_000;

const TRIAGE_JSON_SCHEMA = {
  type: "object",
  properties: {
    identification: { type: "string", description: "Plain English — what is visible in the photo." },
    safety_steps: {
      type: "array",
      items: { type: "string" },
      description: "Immediate stabilization steps while waiting for a pro.",
    },
    shutoff_warnings: {
      type: "array",
      items: { type: "string" },
      description: "Shutoff or safety warnings (gas, water main, breaker).",
    },
    danger: { type: "boolean", description: "True if emergency services should be called first." },
    diagnostic: {
      type: "string",
      enum: ["leak", "no_water", "no_heat", "electrical", "cosmetic", "unknown"],
    },
    niche_hint: { type: "string" },
  },
  required: ["identification", "safety_steps", "shutoff_warnings", "danger", "diagnostic", "niche_hint"],
  additionalProperties: false,
} as const;

export function photoTriageJsonSchema(): typeof TRIAGE_JSON_SCHEMA {
  return TRIAGE_JSON_SCHEMA;
}

export function normalizePhotoTriagePayload(raw: unknown): PhotoTriageResult | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const diagnosticRaw = String(row.diagnostic || "unknown");
  const diagnostic = (
    ["leak", "no_water", "no_heat", "electrical", "cosmetic", "unknown"] as const
  ).includes(diagnosticRaw as CrisisDiagnostic)
    ? (diagnosticRaw as CrisisDiagnostic)
    : "unknown";
  const steps = Array.isArray(row.safety_steps)
    ? row.safety_steps.map((s) => String(s).trim()).filter(Boolean).slice(0, 5)
    : [];
  const warnings = Array.isArray(row.shutoff_warnings)
    ? row.shutoff_warnings.map((s) => String(s).trim()).filter(Boolean).slice(0, 4)
    : [];
  const identification = String(row.identification || "").replace(/\s+/g, " ").trim().slice(0, 600);
  if (!identification) return null;
  return {
    identification,
    safetySteps: steps.length ? steps : safetyStepsFor(diagnostic, String(row.niche_hint || "")),
    shutoffWarnings: warnings,
    danger: row.danger === true,
    diagnostic,
    nicheHint: String(row.niche_hint || "").slice(0, 40),
  };
}

export function offlinePhotoTriage(niche?: string): PhotoTriageResult {
  return {
    identification:
      "We could not analyze the photo in this environment. Describe what you are seeing and we will still route you to booking.",
    safetySteps: safetyStepsFor("unknown", niche),
    shutoffWarnings: [
      "If you smell gas, hear arcing, or see active flooding near power — leave the area and call emergency services.",
    ],
    danger: false,
    diagnostic: "unknown",
    nicheHint: niche || "",
  };
}

export function triageBookUrl(
  slug: string,
  ref: string,
  summary: string,
  options?: { diagnostic?: string },
): string {
  const cleanSlug = slug.replace(/^\/+/, "").replace(/\/book$/, "");
  const params = new URLSearchParams();
  params.set("triageRef", ref);
  params.set("concierge", "emergency");
  if (summary.trim()) params.set("triageSummary", summary.trim().slice(0, 220));
  if (options?.diagnostic) params.set("triageDiagnostic", options.diagnostic.slice(0, 40));
  params.set("utm_source", "concierge_photo");
  return `/${cleanSlug}/book?${params.toString()}`;
}

export const TRIAGE_SESSION_PREFIX = "axiom_triage_";

/** Public JSON shape — never echoes uploaded image bytes. */
export function photoTriagePublicJson(result: {
  ref: string;
  sessionKey: string;
  triage: PhotoTriageResult;
  bookUrl: string;
}) {
  return {
    ok: true as const,
    ref: result.ref,
    sessionKey: result.sessionKey,
    triage: result.triage,
    bookUrl: result.bookUrl,
    storageHint: {
      key: result.sessionKey,
      payload: {
        identification: result.triage.identification,
        safetySteps: result.triage.safetySteps,
        shutoffWarnings: result.triage.shutoffWarnings,
        diagnostic: result.triage.diagnostic,
        danger: result.triage.danger,
        note: "",
      },
    },
  };
}