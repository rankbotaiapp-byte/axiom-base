/** Pure helpers for tenant slug + custom domain wiring (no I/O). */

export const TENANT_SLUG_MIN = 3;
export const TENANT_SLUG_MAX = 48;

export const TENANT_SLUG_RESERVED = new Set([
  "master",
  "admin",
  "api",
  "login",
  "pricing",
  "privacy",
  "terms",
  "t",
  "book",
  "onboard",
  "welcome",
  "shops",
  "demo",
  "companion",
  "axiom",
  "preview",
  "security",
  "invite",
  "index",
  "robots",
  "sitemap",
  "favicon",
]);

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export type SlugSanitizeResult =
  | { ok: true; slug: string }
  | { ok: false; reason: string };

export function sanitizeTenantSlug(raw: string): SlugSanitizeResult {
  const slug = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, TENANT_SLUG_MAX);
  if (slug.length < TENANT_SLUG_MIN) {
    return { ok: false, reason: `Use ${TENANT_SLUG_MIN}–${TENANT_SLUG_MAX} characters (letters, numbers, hyphens).` };
  }
  if (!SLUG_RE.test(slug)) {
    return { ok: false, reason: "Only lowercase letters, numbers, and single hyphens." };
  }
  if (TENANT_SLUG_RESERVED.has(slug)) {
    return { ok: false, reason: "That path is reserved for Axiom system routes." };
  }
  return { ok: true, slug };
}

export function normalizeCustomDomain(raw: string): string | null {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return null;
  const withoutProtocol = trimmed.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  const host = withoutProtocol.split(":")[0]?.trim() ?? "";
  if (!host || host.includes("..") || !host.includes(".")) return null;
  if (host.length > 253) return null;
  return host;
}

export function apexDomain(host: string): string {
  const parts = host.split(".").filter(Boolean);
  if (parts.length <= 2) return host;
  const tld2 = new Set(["co.uk", "com.au", "co.nz"]);
  const tail2 = parts.slice(-2).join(".");
  if (tld2.has(tail2) && parts.length >= 3) return parts.slice(-3).join(".");
  return parts.slice(-2).join(".");
}

export type CustomDomainMode = "booking_subdomain" | "main_website";

export function customDomainTarget(mode: CustomDomainMode, userInput: string): string | null {
  const base = normalizeCustomDomain(userInput);
  if (!base) return null;
  if (mode === "booking_subdomain") {
    const apex = apexDomain(base);
    if (base === apex) return `book.${apex}`;
    if (base.startsWith("book.")) return base;
    return `book.${apex}`;
  }
  if (base.startsWith("www.")) return base;
  const apex = apexDomain(base);
  return base === apex ? `www.${apex}` : base;
}

export type DnsRecordKind = "CNAME" | "A";

export function dnsRecordForHost(host: string): { kind: DnsRecordKind; name: string; target: string } {
  const apex = apexDomain(host);
  if (host === apex) {
    return { kind: "A", name: "@", target: "76.76.21.21" };
  }
  const sub = host.endsWith(`.${apex}`) ? host.slice(0, -(apex.length + 1)) : host;
  return { kind: "CNAME", name: sub || "www", target: "cname.vercel-dns.com" };
}

export type RegistrarId =
  | "godaddy"
  | "namecheap"
  | "cloudflare"
  | "squarespace"
  | "wix"
  | "bluehost"
  | "other";

export type RegistrarDetectResult = {
  registrar: RegistrarId;
  label: string;
  dnsSettingsUrl: string;
};

export function detectRegistrarFromNs(nameservers: string[], domain: string): RegistrarDetectResult {
  const joined = nameservers.join(" ").toLowerCase();
  const apex = apexDomain(domain);
  if (/domaincontrol\.com|godaddy/.test(joined)) {
    return {
      registrar: "godaddy",
      label: "GoDaddy",
      dnsSettingsUrl: `https://dcc.godaddy.com/manage/dns?domainName=${encodeURIComponent(apex)}`,
    };
  }
  if (/registrar-servers\.com|namecheap/.test(joined)) {
    return {
      registrar: "namecheap",
      label: "Namecheap",
      dnsSettingsUrl: `https://ap.www.namecheap.com/domains/domaincontrolpanel/${encodeURIComponent(apex)}`,
    };
  }
  if (/cloudflare\.com/.test(joined)) {
    return {
      registrar: "cloudflare",
      label: "Cloudflare",
      dnsSettingsUrl: "https://dash.cloudflare.com/",
    };
  }
  if (/squarespace|googledomains|google\.com/.test(joined)) {
    return {
      registrar: "squarespace",
      label: "Squarespace / Google Domains",
      dnsSettingsUrl: "https://domains.squarespace.com/",
    };
  }
  if (/wixdns|wix\.com/.test(joined)) {
    return {
      registrar: "wix",
      label: "Wix",
      dnsSettingsUrl: "https://manage.wix.com/account/domains",
    };
  }
  if (/bluehost\.com/.test(joined)) {
    return {
      registrar: "bluehost",
      label: "Bluehost",
      dnsSettingsUrl: `https://my.bluehost.com/hosting/app#/domains/${encodeURIComponent(apex)}`,
    };
  }
  return {
    registrar: "other",
    label: "Your registrar",
    dnsSettingsUrl: `https://${apex}`,
  };
}

export function customDomainLookupHosts(host: string): string[] {
  const normalized = host.trim().toLowerCase();
  const out = new Set<string>([normalized]);
  if (normalized.startsWith("www.")) out.add(normalized.slice(4));
  else out.add(`www.${normalized}`);
  return [...out];
}

const AXIOM_PRIMARY_HOSTS = new Set([
  "rankbotapp.com",
  "www.rankbotapp.com",
  "localhost",
  "127.0.0.1",
]);

export function normalizeRequestHost(hostHeader: string | null): string {
  const raw = (hostHeader ?? "").trim().toLowerCase();
  if (!raw) return "";
  return raw.split(":")[0] ?? "";
}

export function isAxiomPrimaryHost(host: string): boolean {
  if (!host) return true;
  if (AXIOM_PRIMARY_HOSTS.has(host)) return true;
  if (host.endsWith(".vercel.app")) return true;
  return false;
}

export function shouldSkipCustomDomainMiddleware(pathname: string): boolean {
  if (pathname === "/favicon.ico" || pathname === "/robots.txt") return true;
  if (pathname.startsWith("/_next")) return true;
  if (pathname.startsWith("/api")) return true;
  if (pathname.startsWith("/master")) return true;
  if (pathname.startsWith("/media")) return true;
  return false;
}

/** Resolve an internal rewrite for white-label hosts (pure, testable). */
export function middlewareRewritePath(pathname: string, tenantSlug: string): string | null {
  const clean = pathname || "/";
  if (shouldSkipCustomDomainMiddleware(clean)) return null;
  const prefix = `/t/${tenantSlug}`;
  if (clean === "/" || clean === "") return prefix;
  if (clean === prefix || clean.startsWith(`${prefix}/`)) return null;
  if (clean.startsWith("/t/")) {
    const rest = clean.slice("/t/".length);
    const slash = rest.indexOf("/");
    const tail = slash >= 0 ? rest.slice(slash) : "";
    return `${prefix}${tail || ""}`;
  }
  return null;
}

export function mergePreviousSlugs(current: string[], added: string): string[] {
  const next = [...current];
  const key = added.trim().toLowerCase();
  if (key && !next.includes(key)) next.push(key);
  return next;
}

export function shareableTenantPath(slug: string): string {
  return `/t/${slug}`;
}