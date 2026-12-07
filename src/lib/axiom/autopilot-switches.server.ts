import { getSql } from "@/lib/db";
import {
  AUTOPILOT_SWITCH_ROW_ID,
  DEFAULT_AUTOPILOT_SWITCHES,
  mergeAutopilotSwitches,
  parseAutopilotSwitches,
  type AutopilotSwitchKey,
  type AutopilotSwitches,
} from "./autopilot-switches.ts";

type Row = {
  axiom_brand_autopilot: boolean;
  collage_auto_crop: boolean;
  concierge_widget: boolean;
  exit_intent_checkin: boolean;
  emergency_photo_triage: boolean;
  updated_at: string;
};

function missingRelation(err: unknown): boolean {
  const message = err instanceof Error ? err.message : "";
  return /does not exist|undefined_table|undefined_column/i.test(message);
}

function rowToSwitches(row: Row | undefined): AutopilotSwitches {
  if (!row) return { ...DEFAULT_AUTOPILOT_SWITCHES };
  return parseAutopilotSwitches(row);
}

export async function readAutopilotSwitches(): Promise<{ switches: AutopilotSwitches; updatedAt: string | null }> {
  const sql = await getSql();
  try {
    const rows = await sql<Row>`
      select axiom_brand_autopilot, collage_auto_crop, concierge_widget,
             exit_intent_checkin, emergency_photo_triage, updated_at::text
      from autopilot_controls
      where id = ${AUTOPILOT_SWITCH_ROW_ID}
      limit 1
    `;
    const row = rows[0];
    return {
      switches: rowToSwitches(row),
      updatedAt: row?.updated_at ?? null,
    };
  } catch (err) {
    if (missingRelation(err)) {
      return { switches: { ...DEFAULT_AUTOPILOT_SWITCHES }, updatedAt: null };
    }
    return { switches: { ...DEFAULT_AUTOPILOT_SWITCHES }, updatedAt: null };
  }
}

export async function writeAutopilotSwitches(
  patch: Partial<Record<AutopilotSwitchKey, boolean>>,
): Promise<{ switches: AutopilotSwitches; updatedAt: string | null }> {
  const current = await readAutopilotSwitches();
  const next = mergeAutopilotSwitches(current.switches, patch);
  const sql = await getSql();
  try {
    const rows = await sql<{ updated_at: string }>`
      insert into autopilot_controls (
        id, axiom_brand_autopilot, collage_auto_crop, concierge_widget,
        exit_intent_checkin, emergency_photo_triage, updated_at
      ) values (
        ${AUTOPILOT_SWITCH_ROW_ID},
        ${next.axiom_brand_autopilot},
        ${next.collage_auto_crop},
        ${next.concierge_widget},
        ${next.exit_intent_checkin},
        ${next.emergency_photo_triage},
        now()
      )
      on conflict (id) do update set
        axiom_brand_autopilot = excluded.axiom_brand_autopilot,
        collage_auto_crop = excluded.collage_auto_crop,
        concierge_widget = excluded.concierge_widget,
        exit_intent_checkin = excluded.exit_intent_checkin,
        emergency_photo_triage = excluded.emergency_photo_triage,
        updated_at = now()
      returning updated_at::text
    `;
    return { switches: next, updatedAt: rows[0]?.updated_at ?? null };
  } catch (err) {
    if (missingRelation(err)) {
      return { switches: next, updatedAt: null };
    }
    throw err;
  }
}

export async function requireAutopilotSwitch(
  key: AutopilotSwitchKey,
): Promise<{ ok: true; switches: AutopilotSwitches } | { ok: false; switches: AutopilotSwitches }> {
  const { switches } = await readAutopilotSwitches();
  if (!switches[key]) return { ok: false, switches };
  return { ok: true, switches };
}