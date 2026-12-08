import { NextResponse, type NextRequest } from "next/server";
import {
  isAxiomPrimaryHost,
  middlewareRewritePath,
  normalizeRequestHost,
  shouldSkipCustomDomainMiddleware,
} from "@/lib/axiom/custom-domain";

const LEGAL = new Set(["/privacy", "/privacy/", "/terms", "/terms/"]);

async function tenantSlugForHost(host: string): Promise<string | null> {
  const url = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim().replace(/\/$/, "");
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY || "").trim();
  if (!url || !key || !host) return null;

  const candidates = host.startsWith("www.") ? [host, host.slice(4)] : [host, `www.${host}`];
  for (const candidate of candidates) {
    const res = await fetch(
      `${url}/rest/v1/tenants?custom_domain=eq.${encodeURIComponent(candidate)}&select=slug&limit=1`,
      {
        headers: { apikey: key, authorization: `Bearer ${key}` },
        cache: "no-store",
      },
    ).catch(() => null);
    if (!res?.ok) continue;
    const rows = (await res.json()) as Array<{ slug: string }>;
    if (rows[0]?.slug) return rows[0].slug;
  }
  return null;
}

/**
 * White-label hosts rewrite to `/t/[slug]`; legal paths stay on the host that received the request.
 */
export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (LEGAL.has(pathname)) {
    return NextResponse.next({
      request: { headers: request.headers },
    });
  }

  const host = normalizeRequestHost(request.headers.get("host"));
  if (!isAxiomPrimaryHost(host) && host && !shouldSkipCustomDomainMiddleware(pathname)) {
    const tenantSlug = await tenantSlugForHost(host);
    if (tenantSlug) {
      const rewritePath = middlewareRewritePath(pathname, tenantSlug);
      if (rewritePath) {
        const rewriteUrl = request.nextUrl.clone();
        rewriteUrl.pathname = rewritePath;
        return NextResponse.rewrite(rewriteUrl);
      }
    }
  }

  return NextResponse.next({
    request: { headers: request.headers },
  });
}

export const config = {
  matcher: [
    "/privacy",
    "/privacy/",
    "/terms",
    "/terms/",
    "/((?!_next/static|_next/image|favicon.ico|robots.txt).*)",
  ],
};