import "server-only";

import { env } from "@/lib/env.server";
import { nationalDigits } from "./axiom-business-number.ts";
import { toE164 } from "./notify-target.ts";
import { resolvePublicAppOrigin } from "./public-app-url.ts";

function twilioCreds(): { sid: string; token: string } | null {
  const sid = env("TWILIO_ACCOUNT_SID");
  const token = env("TWILIO_AUTH_TOKEN");
  if (!sid || !token) return null;
  return { sid, token };
}

function authHeader(creds: { sid: string; token: string }): string {
  return `Basic ${Buffer.from(`${creds.sid}:${creds.token}`).toString("base64")}`;
}

export function preferredAreaCodeFromPhone(phone: string | undefined): string {
  const digits = nationalDigits(phone || "");
  if (digits.length >= 10) return digits.slice(0, 3);
  return "";
}

export async function purchaseLocalTwilioNumber(input: {
  areaCode?: string;
  avoid?: ReadonlySet<string>;
}): Promise<string | null> {
  const creds = twilioCreds();
  if (!creds) return null;
  const area = (input.areaCode || "").replace(/\D/g, "").slice(0, 3);
  const searchUrl = area
    ? `https://api.twilio.com/2010-04-01/Accounts/${creds.sid}/AvailablePhoneNumbers/US/Local.json?AreaCode=${area}&PageSize=5`
    : `https://api.twilio.com/2010-04-01/Accounts/${creds.sid}/AvailablePhoneNumbers/US/Local.json?PageSize=5`;
  const search = await fetch(searchUrl, {
    headers: { Authorization: authHeader(creds) },
    signal: AbortSignal.timeout(12_000),
  }).catch(() => null);
  if (!search?.ok) return null;
  const json = (await search.json().catch(() => ({}))) as {
    available_phone_numbers?: { phone_number?: string }[];
  };
  const avoid = input.avoid ?? new Set<string>();
  for (const row of json.available_phone_numbers ?? []) {
    const e164 = toE164(row.phone_number || "");
    if (e164 && !avoid.has(e164)) {
      const buy = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${creds.sid}/IncomingPhoneNumbers.json`, {
        method: "POST",
        headers: {
          Authorization: authHeader(creds),
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({ PhoneNumber: e164 }),
        signal: AbortSignal.timeout(15_000),
      }).catch(() => null);
      if (buy?.ok) return e164;
    }
  }
  return null;
}

export async function bindTwilioNumberWebhooks(input: {
  e164: string;
  slug: string;
  origin?: string;
}): Promise<{ ok: boolean; sid?: string; detail: string }> {
  const creds = twilioCreds();
  if (!creds) return { ok: false, detail: "twilio_not_configured" };
  const origin = resolvePublicAppOrigin(input.origin) || "https://www.rankbotapp.com";
  const voiceUrl = `${origin}/api/webhooks/twilio/voice`;
  const smsUrl = `${origin}/api/twilio/inbound`;
  const list = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${creds.sid}/IncomingPhoneNumbers.json?PhoneNumber=${encodeURIComponent(input.e164)}`,
    { headers: { Authorization: authHeader(creds) }, signal: AbortSignal.timeout(10_000) },
  ).catch(() => null);
  if (!list?.ok) return { ok: false, detail: "list_failed" };
  const listed = (await list.json().catch(() => ({}))) as {
    incoming_phone_numbers?: { sid?: string }[];
  };
  const sid = listed.incoming_phone_numbers?.[0]?.sid;
  if (!sid) return { ok: false, detail: "number_not_in_account" };
  const params = new URLSearchParams({
    VoiceUrl: voiceUrl,
    VoiceMethod: "POST",
    SmsUrl: smsUrl,
    SmsMethod: "POST",
    FriendlyName: `Axiom · ${input.slug}`.slice(0, 64),
  });
  const patch = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${creds.sid}/IncomingPhoneNumbers/${sid}.json`,
    {
      method: "POST",
      headers: {
        Authorization: authHeader(creds),
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: params,
      signal: AbortSignal.timeout(12_000),
    },
  ).catch(() => null);
  if (!patch?.ok) return { ok: false, detail: "patch_failed" };

  const messagingSid = env("TWILIO_MESSAGING_SERVICE_SID");
  if (messagingSid) {
    await fetch(
      `https://messaging.twilio.com/v1/Services/${messagingSid}/PhoneNumbers`,
      {
        method: "POST",
        headers: {
          Authorization: authHeader(creds),
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({ PhoneNumberSid: sid }),
        signal: AbortSignal.timeout(10_000),
      },
    ).catch(() => undefined);
  }

  return { ok: true, sid, detail: "bound" };
}