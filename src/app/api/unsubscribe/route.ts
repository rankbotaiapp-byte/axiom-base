import { NextResponse } from "next/server";
import { suppressContact } from "@/lib/axiom/lifecycle.server";
import { unsubscribeSecretConfigured, verifyUnsubscribeToken } from "@/lib/axiom/unsubscribe";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Outcome = { ok: true; email: string } | { ok: false; status: number; error: string };

async function unsubscribe(url: URL): Promise<Outcome> {
  const email = (url.searchParams.get("email") || "").trim().toLowerCase();
  const token = (url.searchParams.get("token") || "").trim();
  if (!email.includes("@")) return { ok: false, status: 400, error: "Missing email." };
  if (!unsubscribeSecretConfigured()) return { ok: false, status: 503, error: "Unsubscribe signing is not configured." };
  if (!verifyUnsubscribeToken(email, token)) return { ok: false, status: 401, error: "Invalid unsubscribe link." };
  try {
    await suppressContact({ email, reason: "unsubscribe" });
  } catch (err) {
    console.error("[unsubscribe] could not record", err instanceof Error ? err.message.slice(0, 160) : err);
    return { ok: false, status: 503, error: "We could not record that just now." };
  }
  void import("@/lib/axiom/growth-engine.server")
    .then((mod) => mod.recordFunnelEvent({ leadId: email.slice(0, 80), event: "unsubscribed" }))
    .catch(() => undefined);
  return { ok: true, email };
}

function page(title: string, body: string, status: number): Response {
  const esc = (v: string) =>
    v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title></head>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#050507;color:#e8edf2;font:16px/1.6 Arial,Helvetica,sans-serif;padding:16px">
<main style="max-width:460px;text-align:center"><p style="font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#00ffcc">Axiom</p>
<h1 style="font-size:24px;margin:8px 0 12px">${esc(title)}</h1><p style="color:#b8c2cc">${esc(body)}</p>
<p style="margin-top:28px;font-size:12px;color:#7d8894">Gear Guardian LLC (DBA Axiom) · 8777 West Evans Creek Rd, Rogue River, OR 97537 · <a href="/privacy" style="color:#00ffcc">Privacy</a></p></main></body></html>`;
  return new Response(html, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}

/** Footer link: suppress, then show a plain confirmation page (JSON for API callers). */
export async function GET(request: Request) {
  const result = await unsubscribe(new URL(request.url));
  if ((request.headers.get("accept") || "").includes("application/json")) {
    return result.ok
      ? NextResponse.json({ ok: true, suppressed: result.email })
      : NextResponse.json({ ok: false, error: result.error }, { status: result.status });
  }
  return result.ok
    ? page("You're unsubscribed", `${result.email} will not receive any more Axiom emails.`, 200)
    : page("That link didn't work", `${result.error} Reply "unsubscribe" to any Axiom email and we'll remove you by hand.`, result.status);
}

/** RFC 8058 one-click (List-Unsubscribe-Post): mail clients POST to the same signed URL. */
export async function POST(request: Request) {
  const result = await unsubscribe(new URL(request.url));
  return result.ok
    ? NextResponse.json({ ok: true, suppressed: result.email })
    : NextResponse.json({ ok: false, error: result.error }, { status: result.status });
}
