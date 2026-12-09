import { NextResponse } from "next/server";
import { randomInt } from "node:crypto";
import { z } from "zod";
import { getSql } from "@/lib/db";
import { cleanShopSlug } from "@/lib/axiom/hydrate-storefront";
import { isReserved555Number } from "@/lib/axiom/demand-radar";
import { toE164 } from "@/lib/axiom/notify-target";
import {
  hashTenantAdminPassword,
  TENANT_ADMIN_PASSWORD_MIN,
} from "@/lib/axiom/tenant-admin-password.server";
import { attachTenantAdminSessionCookie } from "@/lib/axiom/tenant-admin-session.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const sendSchema = z.object({
  action: z.literal("send"),
  slug: z.string().min(2).max(80),
});

const confirmSchema = z.object({
  action: z.literal("confirm"),
  slug: z.string().min(2).max(80),
  code: z.string().regex(/^\d{6}$/),
  password: z.string().min(TENANT_ADMIN_PASSWORD_MIN).max(200),
});

export async function POST(request: Request) {
  const json = (await request.json().catch(() => null)) as unknown;
  const send = sendSchema.safeParse(json);
  if (send.success) {
    const slug = cleanShopSlug(send.data.slug);
    const sql = await getSql();
    const shops = await sql<{
      id: string;
      owner_phone: string | null;
      notify_phone: string | null;
      notification_phone: string | null;
    }>`
      select id, owner_phone, notify_phone, notification_phone
      from shops where slug = ${slug} limit 1
    `.catch(() => []);
    const shop = shops[0];
    if (!shop) return NextResponse.json({ ok: false, error: "Shop not found." }, { status: 404 });
    const phone =
      toE164(shop.notification_phone || "") ||
      toE164(shop.notify_phone || "") ||
      toE164(shop.owner_phone || "");
    if (!phone || isReserved555Number(phone)) {
      return NextResponse.json({ ok: false, error: "No mobile on file for this shop." }, { status: 400 });
    }
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    const eventId = `admin_otp_${slug}`.slice(0, 80);
    const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
    await sql`
      insert into shop_events (id, shop_id, type, payload)
      values (
        ${eventId},
        ${shop.id},
        ${"admin_password_otp"},
        ${JSON.stringify({ code, expiresAt })}
      )
      on conflict (id) do update set payload = excluded.payload
    `.catch(() => undefined);

    const { sendSms } = await import("@/lib/axiom/twilio-booking.server");
    const { appendMessagingNotice } = await import("@/lib/axiom/legal-notices");
    const body = appendMessagingNotice(`Axiom admin reset code: ${code}. Expires in 15 minutes.`, "sms");
    const sent = await sendSms(phone, body);
    if (!sent.ok) {
      return NextResponse.json({ ok: false, error: "Could not send SMS. Try again later." }, { status: 502 });
    }
    return NextResponse.json({ ok: true, sent: true });
  }

  const confirm = confirmSchema.safeParse(json);
  if (confirm.success) {
    const slug = cleanShopSlug(confirm.data.slug);
    const sql = await getSql();
    const eventId = `admin_otp_${slug}`.slice(0, 80);
    const rows = await sql<{ shop_id: string; payload: string }>`
      select shop_id, payload from shop_events where id = ${eventId} limit 1
    `.catch(() => []);
    const row = rows[0];
    if (!row) return NextResponse.json({ ok: false, error: "Reset code expired." }, { status: 400 });
    let parsedPayload: { code?: string; expiresAt?: string } = {};
    try {
      parsedPayload = JSON.parse(row.payload || "{}") as { code?: string; expiresAt?: string };
    } catch {
      parsedPayload = {};
    }
    if (parsedPayload.code !== confirm.data.code) {
      return NextResponse.json({ ok: false, error: "Incorrect code." }, { status: 401 });
    }
    if (parsedPayload.expiresAt && Date.parse(parsedPayload.expiresAt) < Date.now()) {
      return NextResponse.json({ ok: false, error: "Reset code expired." }, { status: 410 });
    }
    let hash: string;
    try {
      hash = hashTenantAdminPassword(confirm.data.password);
    } catch (err) {
      return NextResponse.json(
        { ok: false, error: err instanceof Error ? err.message : "Password rejected." },
        { status: 400 },
      );
    }
    await sql`
      update shops set admin_password_hash = ${hash}, admin_password_set_at = now()
      where id = ${row.shop_id} and slug = ${slug}
    `.catch(() => undefined);
    await sql`delete from shop_events where id = ${eventId}`.catch(() => undefined);
    const response = NextResponse.json({ ok: true, slug });
    attachTenantAdminSessionCookie(response, request, slug);
    return response;
  }

  return NextResponse.json({ ok: false, error: "Invalid payload." }, { status: 400 });
}