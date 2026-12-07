import { getSql } from "@/lib/db";
import { newId } from "@/lib/utils";
import { evaluateOutboundGate, type OutboundGate } from "./platform-guards.ts";

export async function recordDeadLetter(input: {
  source: string;
  reason: string;
  payload?: Record<string, unknown>;
  testRunId?: string;
}): Promise<void> {
  try {
    const sql = await getSql();
    await sql`
      insert into axiom_dead_letters (id, source, reason, payload, test_run_id)
      values (
        ${newId("dl")},
        ${String(input.source || "").slice(0, 80)},
        ${String(input.reason || "").slice(0, 240)},
        ${JSON.stringify(input.payload || {})}::jsonb,
        ${String(input.testRunId || "").slice(0, 80)}
      )
    `.catch(() => undefined);
  } catch {
    // Dead-letter logging must never block outbound fail-closed paths.
  }
}

export async function gateOrDeadLetter(
  source: string,
  input: Parameters<typeof evaluateOutboundGate>[0],
  payload?: Record<string, unknown>,
): Promise<OutboundGate> {
  const gate = evaluateOutboundGate(input);
  if (!gate.allow) {
    await recordDeadLetter({ source, reason: gate.reason, payload });
  }
  return gate;
}
