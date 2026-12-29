import { isReserved555Number } from "./demand-radar";

export type MorningPreloadGuardInput = {
  contactPhone: string;
  outreachStatus?: string | null;
  smokeTestBatch?: string | null;
};

/** Rows excluded from axiom-morning nightly preload (pure — safe for unit tests). */
export function morningPreloadRowExcluded(input: MorningPreloadGuardInput): {
  excluded: boolean;
  reason: "reserved_555" | "outreach_status_draft" | "smoke_test_batch" | "";
} {
  if (isReserved555Number(input.contactPhone)) {
    return { excluded: true, reason: "reserved_555" };
  }
  const status = String(input.outreachStatus ?? "").trim().toLowerCase();
  if (status === "draft") {
    return { excluded: true, reason: "outreach_status_draft" };
  }
  const batch = String(input.smokeTestBatch ?? "").trim();
  if (batch) {
    return { excluded: true, reason: "smoke_test_batch" };
  }
  return { excluded: false, reason: "" };
}