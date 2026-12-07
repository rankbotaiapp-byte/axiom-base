import "server-only";
import { getSql } from "@/lib/db";
import { newId } from "@/lib/utils";
import { env } from "@/lib/env.server";
import { parseOutreachMode } from "./outreach-queue";
import { destinationSuppressed } from "./outreach-suppression.server";
import {
  isTestDriveBookReply,
  nicheEmergencyTestSms,
  normalizeTestDrivePhone,
  TEST_DRIVE_MESSAGE_KIND,
  TEST_DRIVE_RATE_PER_PHONE_HOUR,
  TEST_DRIVE_RATE_PER_SLUG_DAY,
  testDriveBookedReceipt,
  testDriveRateAllowed,
} from "./test-drive";
import { last10Digits } from "./outreach-live-optimizer.ts";

type Sql = Awaited<ReturnType<typeof getSql>>;

const memoryBuckets = new Map<string, number>();

function hourBucket(now = new Date()): string {
  return `${now.getUTCFullYear()}-${now.getUTCMonth()}-${now.getUTCDate()}-${now.getUTCHours()}`;
}

function dayBucket(now = new Date()): string {
  return `${now.getUTCFullYear()}-${now.getUTCMonth()}-${now.getUTCDate()}`;
}

async function countSessions(
  sql: Sql,
  filter: "phone_hour" | "slug_day",
  key: string,
): Promise<number | null> {
  try {
    if (filter === "phone_hour") {
      const rows = await sql<{ n: number }>`
        select count(*)::int as n from test_drive_sessions
        where owner_phone = ${key}
          and created_at >= now() - interval '1 hour'
      `;
      return rows[0]?.n ?? 0;
    }
    const rows = await sql<{ n: number }>`
      select count(*)::int as n from test_drive_sessions
      where shop_slug = ${key}
        and created_at >= now() - interval '1 day'
    `;
    return rows[0]?.n ?? 0;
  } catch {
    return null;
  }
}

export async function testDriveRateLimited(slug: string, phone: string): Promise<{ ok: boolean; reason?: string }> {
  const sql = await getSql();
  const e164 = normalizeTestDrivePhone(phone);
  const phoneHour = await countSessions(sql, "phone_hour", e164);
  const slugDay = await countSessions(sql, "slug_day", slug);
  const bucketPh = `ph:${e164}:${hourBucket()}`;
  const bucketSlug = `slug:${slug}:${dayBucket()}`;
  const memPh = memoryBuckets.get(bucketPh) ?? 0;
  const memSlug = memoryBuckets.get(bucketSlug) ?? 0;
  const phoneCount = phoneHour ?? memPh;
  const slugCount = slugDay ?? memSlug;
  const allowed = testDriveRateAllowed(phoneCount, slugCount);
  if (!allowed.ok) {
    return { ok: false, reason: allowed.reason };
  }
  memoryBuckets.set(bucketPh, phoneCount + 1);
  memoryBuckets.set(bucketSlug, slugCount + 1);
  return { ok: true };
}

async function sendTestDriveSms(to: string, body: string): Promise<{ status: string; detail?: string }> {
  const mode = parseOutreachMode(env("OUTREACH_MODE"));
  if (mode !== "live") {
    return { status: "sent", detail: "simulated owner_test_drive" };
  }
  const { deliverOutreachMessage, missingOutreachCredentials } = await import("./notify.server");
  if (missingOutreachCredentials().length) {
    return { status: "skipped", detail: "missing_twilio" };
  }
  const result = await deliverOutreachMessage({
    channel: "sms",
    to,
    subject: "Dispatch test-drive",
    body,
  });
  return { status: result.status, detail: result.detail };
}

export async function startOwnerTestDrive(input: {
  slug: string;
  phone: string;
  niche?: string;
}): Promise<
  | { ok: true; sessionId: string; simulated: boolean; delivery: string }
  | { ok: false; error: string; code?: string }
> {
  const slug = input.slug.trim().slice(0, 80);
  const phone = normalizeTestDrivePhone(input.phone);
  if (phone.replace(/\D/g, "").length < 10) {
    return { ok: false, error: "Enter a mobile number we can text.", code: "invalid_phone" };
  }
  const limited = await testDriveRateLimited(slug, phone);
  if (!limited.ok) {
    return { ok: false, error: "Too many test-drive texts. Try again later.", code: limited.reason };
  }

  const sql = await getSql();
  if (await destinationSuppressed(sql, { leadSlug: slug, phone, email: "" })) {
    return { ok: false, error: "This number is opted out.", code: "suppressed" };
  }

  const shopRows = await sql<{ id: string; name: string; niche: string | null }>`
    select id, name, niche from shops where slug = ${slug} limit 1
  `;
  const shop = shopRows[0];
  const businessName = shop?.name || slug;
  const niche = input.niche || shop?.niche || "trades";
  const body = nicheEmergencyTestSms({ businessName, niche });
  const sessionId = newId("tds");
  const simulated = parseOutreachMode(env("OUTREACH_MODE")) !== "live";

  const delivery = await sendTestDriveSms(phone, body);

  await sql`
    insert into test_drive_sessions (
      id, shop_id, shop_slug, owner_phone, niche, status, message_kind, is_simulated, scenario
    ) values (
      ${sessionId},
      ${shop?.id ?? null},
      ${slug},
      ${phone},
      ${niche},
      'sent',
      ${TEST_DRIVE_MESSAGE_KIND},
      true,
      ${delivery.detail || delivery.status}
    )
  `.catch(() => undefined);

  return {
    ok: true,
    sessionId,
    simulated,
    delivery: delivery.status,
  };
}

function phonesMatch(a: string, b: string): boolean {
  return last10Digits(a) === last10Digits(b) && last10Digits(a).length >= 10;
}

export async function handleTestDriveInbound(input: {
  shopId: string | null;
  shopSlug?: string;
  from: string;
  body: string;
}): Promise<{ handled: boolean; reply: string }> {
  if (!isTestDriveBookReply(input.body)) return { handled: false, reply: "" };
  const sql = await getSql();
  let rows: { id: string; shop_slug: string; owner_phone: string }[] = [];
  try {
    if (input.shopId) {
      rows = await sql<{ id: string; shop_slug: string; owner_phone: string }>`
        select id, shop_slug, owner_phone from test_drive_sessions
        where shop_id = ${input.shopId}
          and status = 'sent'
          and created_at >= now() - interval '2 hours'
        order by created_at desc
        limit 8
      `;
    } else if (input.shopSlug) {
      rows = await sql<{ id: string; shop_slug: string; owner_phone: string }>`
        select id, shop_slug, owner_phone from test_drive_sessions
        where shop_slug = ${input.shopSlug}
          and status = 'sent'
          and created_at >= now() - interval '2 hours'
        order by created_at desc
        limit 8
      `;
    }
  } catch {
    return { handled: false, reply: "" };
  }

  const session = rows.find((row) => phonesMatch(input.from, row.owner_phone));
  if (!session) return { handled: false, reply: "" };

  const shopNameRows = input.shopId
    ? await sql<{ name: string }>`select name from shops where id = ${input.shopId} limit 1`.catch(() => [])
    : [];
  const businessName = shopNameRows[0]?.name || session.shop_slug;

  await sql`
    update test_drive_sessions
    set status = 'booked', booked_at = now()
    where id = ${session.id} and status = 'sent'
  `.catch(() => undefined);

  return {
    handled: true,
    reply: testDriveBookedReceipt({ businessName }),
  };
}