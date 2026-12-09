import { NextResponse } from "next/server";
import { isCheckoutSessionId } from "@/lib/axiom/onboard-success";
import {
  activateStorefrontUnlockCheckoutSession,
  readStripeCheckoutSession,
  tenantAdminPublicPath,
} from "@/lib/axiom/checkout-activate.server";
import { attachTenantAdminSessionCookie } from "@/lib/axiom/tenant-admin-session.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const sessionId = url.searchParams.get("session_id")?.trim() || "";
  if (!isCheckoutSessionId(sessionId)) {
    return NextResponse.json({ ok: false, error: "Missing checkout session." }, { status: 400 });
  }
  try {
    const session = await readStripeCheckoutSession(sessionId);
    const activated = await activateStorefrontUnlockCheckoutSession(session, { sendSms: true });
    const redirectPath = `${tenantAdminPublicPath(activated.shopSlug)}?welcome=1`;
    const response = NextResponse.redirect(new URL(redirectPath, request.url), 302);
    attachTenantAdminSessionCookie(response, request, activated.shopSlug);
    return response;
  } catch (err) {
    const message = err instanceof Error ? err.message : "Activation failed.";
    console.error("[checkout/activate]", message.slice(0, 200));
    return NextResponse.json({ ok: false, error: message }, { status: 502 });
  }
}