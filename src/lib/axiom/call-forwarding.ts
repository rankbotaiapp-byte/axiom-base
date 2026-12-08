import { nationalDigits } from "./axiom-business-number";
import { toE164 } from "./notify-target";

export type ForwardingCarrierCode = "*71" | "*92" | "*61";

export type ForwardingDialString = {
  code: ForwardingCarrierCode;
  label: string;
  when: string;
  dial: string;
};

export type LaunchCarrier = "att" | "verizon" | "tmobile" | "other";

export type CarrierForwardingRow = {
  id: string;
  label: string;
  when: string;
  dial: string;
};

/** US 10-digit national number for in-call star codes (no +1). */
export function forwardingNationalNumber(e164: string): string {
  return nationalDigits(e164);
}

/** `1` + ten digits for AT&T / T-Mobile conditional forwarding star codes. */
export function forwardingDialTarget(e164: string): string {
  const ten = forwardingNationalNumber(e164);
  if (ten.length !== 10 || !toE164(e164)) return "";
  return `1${ten}`;
}

/**
 * Conditional (missed / busy / no-answer) forwarding so the truck number stays
 * printed as-is. Unconditional *72 is omitted — that would take over every call.
 */
export function conditionalForwardingCodes(e164: string): ForwardingDialString[] {
  const national = forwardingNationalNumber(e164);
  if (national.length !== 10 || !toE164(e164)) return [];
  return [
    {
      code: "*71",
      label: "Busy / missed",
      when: "Verizon and many US lines — forward when you are on another call.",
      dial: `*71${national}`,
    },
    {
      code: "*92",
      label: "No answer",
      when: "Verizon — forward when the truck line rings out.",
      dial: `*92${national}`,
    },
    {
      code: "*61",
      label: "After-hours / no answer",
      when: "AT&T and GSM — forward unanswered and after-hours rings.",
      dial: `*61${national}`,
    },
  ];
}

function carrierForwardingCodesForKnown(e164: string, carrier: Exclude<LaunchCarrier, "other">): CarrierForwardingRow[] {
  const national = forwardingNationalNumber(e164);
  const target = forwardingDialTarget(e164);
  if (national.length !== 10 || !target) return [];

  if (carrier === "att") {
    return [
      {
        id: "no_answer",
        label: "No answer",
        when: "Forward when you miss a ring on your business line.",
        dial: `*61*${target}#`,
      },
      {
        id: "busy",
        label: "Busy",
        when: "Forward while you are already on a call.",
        dial: `*67*${target}#`,
      },
      {
        id: "unreachable",
        label: "Unreachable",
        when: "Forward when the phone is off or has no signal.",
        dial: `*62*${target}#`,
      },
    ];
  }

  if (carrier === "tmobile") {
    return [
      {
        id: "no_answer",
        label: "No answer",
        when: "Forward when you miss a ring on your business line.",
        dial: `**61*${target}#`,
      },
      {
        id: "busy",
        label: "Busy",
        when: "Forward while you are already on a call.",
        dial: `**67*${target}#`,
      },
      {
        id: "unreachable",
        label: "Unreachable",
        when: "Forward when the phone is off or has no signal.",
        dial: `**62*${target}#`,
      },
    ];
  }

  return [
    {
      id: "busy_missed",
      label: "Busy / missed",
      when: "Forward when you are busy or do not answer.",
      dial: `*71${national}`,
    },
  ];
}

export function carrierForwardingCodes(e164: string, carrier: LaunchCarrier): CarrierForwardingRow[] {
  if (carrier === "other") {
    return [
      ...carrierForwardingCodesForKnown(e164, "att").map((row) => ({
        ...row,
        id: `att_${row.id}`,
        label: `AT&T — ${row.label}`,
      })),
      ...carrierForwardingCodesForKnown(e164, "verizon").map((row) => ({
        ...row,
        id: `vz_${row.id}`,
        label: `Verizon — ${row.label}`,
      })),
      ...carrierForwardingCodesForKnown(e164, "tmobile").map((row) => ({
        ...row,
        id: `tm_${row.id}`,
        label: `T-Mobile — ${row.label}`,
      })),
    ];
  }
  return carrierForwardingCodesForKnown(e164, carrier);
}