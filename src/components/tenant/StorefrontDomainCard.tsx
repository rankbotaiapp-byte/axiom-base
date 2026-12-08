"use client";

import { useCallback, useEffect, useState } from "react";
import type { CustomDomainMode } from "@/lib/axiom/custom-domain";

type DnsPayload = { kind: "CNAME" | "A"; name: string; target: string };
type RegistrarPayload = { registrar: string; label: string; dnsSettingsUrl: string };

export function StorefrontDomainCard({ shopSlug, funded }: { shopSlug: string; funded: boolean }) {
  const shareOrigin =
    typeof window !== "undefined" ? window.location.origin : process.env.NEXT_PUBLIC_APP_URL || "https://rankbotapp.com";
  const [wording, setWording] = useState(shopSlug);
  const [avail, setAvail] = useState<"unknown" | "yes" | "no">("unknown");
  const [availNote, setAvailNote] = useState("");
  const [slugBusy, setSlugBusy] = useState(false);
  const [slugNote, setSlugNote] = useState("");
  const [activeSlug, setActiveSlug] = useState(shopSlug);

  const [mode, setMode] = useState<CustomDomainMode>("booking_subdomain");
  const [domainInput, setDomainInput] = useState("");
  const [domainBusy, setDomainBusy] = useState(false);
  const [domainNote, setDomainNote] = useState("");
  const [connectedDomain, setConnectedDomain] = useState<string | null>(null);
  const [statusLabel, setStatusLabel] = useState<"none" | "pending_dns" | "live">("none");
  const [dns, setDns] = useState<DnsPayload | null>(null);
  const [registrar, setRegistrar] = useState<RegistrarPayload | null>(null);

  const sharePath = `/t/${activeSlug}`;
  const shareUrl = `${shareOrigin.replace(/\/$/, "")}${sharePath}`;

  const checkWording = useCallback(async (value: string) => {
    const q = encodeURIComponent(value);
    const res = await fetch(
      `/api/tenant/slug/check?slug=${q}&shop=${encodeURIComponent(activeSlug)}`,
      { cache: "no-store" },
    );
    if (!res.ok) {
      setAvail("unknown");
      return;
    }
    const body = (await res.json()) as { available?: boolean; reason?: string | null };
    setAvail(body.available ? "yes" : "no");
    setAvailNote(body.reason || "");
  }, [activeSlug]);

  useEffect(() => {
    setWording(shopSlug);
    setActiveSlug(shopSlug);
  }, [shopSlug]);

  useEffect(() => {
    const handle = window.setTimeout(() => {
      if (wording.trim().length >= 3) void checkWording(wording.trim());
      else {
        setAvail("unknown");
        setAvailNote("");
      }
    }, 320);
    return () => window.clearTimeout(handle);
  }, [wording, checkWording]);

  useEffect(() => {
    if (!funded) return;
    void fetch(`/api/tenant/custom-domain/status?shopSlug=${encodeURIComponent(activeSlug)}`)
      .then(async (res) => (res.ok ? ((await res.json()) as Record<string, unknown>) : null))
      .then((body) => {
        if (!body) return;
        setConnectedDomain(typeof body.domain === "string" ? body.domain : null);
        setStatusLabel(
          body.statusLabel === "live" || body.statusLabel === "pending_dns" ? body.statusLabel : "none",
        );
        if (body.dns && typeof body.dns === "object") setDns(body.dns as DnsPayload);
        if (body.registrar && typeof body.registrar === "object") setRegistrar(body.registrar as RegistrarPayload);
      })
      .catch(() => undefined);
  }, [activeSlug, funded]);

  async function saveSlug() {
    setSlugBusy(true);
    setSlugNote("");
    const res = await fetch("/api/tenant/slug", {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ shopSlug: activeSlug, slug: wording.trim() }),
    });
    const body = (await res.json()) as { ok?: boolean; slug?: string; message?: string; error?: string };
    setSlugBusy(false);
    if (!res.ok) {
      setSlugNote(body.error || "Save failed.");
      return;
    }
    if (body.slug) setActiveSlug(body.slug);
    setSlugNote(body.message || "Saved.");
  }

  async function copyShare() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setSlugNote("Share link copied.");
    } catch {
      setSlugNote("Copy failed — select the link manually.");
    }
  }

  async function connectDomain() {
    if (!funded) {
      setDomainNote("Custom domains unlock after your $150/mo or $1,500 plan settles.");
      return;
    }
    setDomainBusy(true);
    setDomainNote("");
    const res = await fetch("/api/tenant/custom-domain", {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ shopSlug: activeSlug, domain: domainInput.trim(), mode }),
    });
    const body = (await res.json()) as {
      ok?: boolean;
      domain?: string;
      dns?: DnsPayload;
      registrar?: RegistrarPayload;
      error?: string;
    };
    setDomainBusy(false);
    if (!res.ok) {
      setDomainNote(body.error || "Could not start domain setup.");
      return;
    }
    if (body.domain) setConnectedDomain(body.domain);
    if (body.dns) setDns(body.dns);
    if (body.registrar) setRegistrar(body.registrar);
    setStatusLabel("pending_dns");
    setDomainNote("DNS record saved — add it at your registrar, then run Check Connection.");
  }

  async function checkDomain() {
    setDomainBusy(true);
    setDomainNote("");
    const res = await fetch(`/api/tenant/custom-domain/status?shopSlug=${encodeURIComponent(activeSlug)}`, {
      credentials: "include",
    });
    const body = (await res.json()) as {
      ok?: boolean;
      verified?: boolean;
      statusLabel?: "none" | "pending_dns" | "live";
      error?: string;
    };
    setDomainBusy(false);
    if (!res.ok) {
      setDomainNote(body.error || "Status check failed.");
      return;
    }
    if (body.statusLabel) setStatusLabel(body.statusLabel);
    setDomainNote(
      body.statusLabel === "live" ? "Live & SSL Active on your domain." : "Pending DNS — propagation can take up to 15 minutes.",
    );
  }

  async function copyText(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      setDomainNote(`${label} copied.`);
    } catch {
      setDomainNote(`Could not copy ${label}.`);
    }
  }

  return (
    <section className="rounded-2xl border border-[#00ffcc]/25 bg-[#050507]/95 p-4 sm:p-5">
      <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-[#00ffcc]">Storefront link & domain</p>

      <div className="mt-3">
        <h2 className="text-base font-semibold text-white">Customize your link wording</h2>
        <p className="mt-1 text-sm text-white/55">Available immediately — old outreach links redirect automatically.</p>
      </div>

      <div className="mt-4">
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-black/40 px-3 py-2">
          <span className="font-mono text-xs text-white/45">rankbotapp.com/t/</span>
          <input
            value={wording}
            onChange={(event) => setWording(event.target.value)}
            className="min-w-[8rem] flex-1 bg-transparent font-mono text-sm text-[#00ffcc] outline-none"
            aria-label="Link wording"
          />
          {avail === "yes" ? (
            <span className="rounded-full border border-emerald-400/40 bg-emerald-400/10 px-2 py-0.5 font-mono text-[9px] uppercase text-emerald-300">
              Available
            </span>
          ) : null}
          {avail === "no" ? (
            <span className="rounded-full border border-[#ff2a3d]/40 bg-[#ff2a3d]/10 px-2 py-0.5 font-mono text-[9px] uppercase text-[#ff8a95]">
              Taken
            </span>
          ) : null}
        </div>
        {availNote ? <p className="mt-1 text-xs text-white/45">{availNote}</p> : null}
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={slugBusy || avail === "no"}
            onClick={() => void saveSlug()}
            className="rounded-full bg-[#FFE500] px-4 py-2 text-sm font-bold text-[#050507] disabled:opacity-50"
          >
            {slugBusy ? "Saving…" : "Save New Link"}
          </button>
          <button
            type="button"
            onClick={() => void copyShare()}
            className="rounded-full border border-[#00ffcc]/45 px-4 py-2 font-mono text-[10px] uppercase tracking-[0.12em] text-[#00ffcc]"
          >
            Copy Shareable Link
          </button>
        </div>
        {slugNote ? <p className="mt-2 text-xs text-white/50">{slugNote}</p> : null}
      </div>

      <div className="mt-8 border-t border-white/10 pt-6">
        <h2 className="text-base font-semibold text-white">Connect your existing website domain</h2>
        <p className="mt-1 text-sm text-white/55">
          {funded ? "Paid plans — point DNS once, we handle SSL." : "Unlocks after $150/mo or $1,500 lifetime (not on $1 trial)."}
        </p>

        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setMode("booking_subdomain")}
            className={`rounded-full border px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.1em] ${
              mode === "booking_subdomain"
                ? "border-[#FFE500]/55 bg-[#FFE500]/15 text-[#FFE500]"
                : "border-white/15 text-white/50"
            }`}
          >
            Keep Existing Website (Recommended)
          </button>
          <button
            type="button"
            onClick={() => setMode("main_website")}
            className={`rounded-full border px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.1em] ${
              mode === "main_website"
                ? "border-[#FFE500]/55 bg-[#FFE500]/15 text-[#FFE500]"
                : "border-white/15 text-white/50"
            }`}
          >
            Use as Main Website
          </button>
        </div>

        <input
          value={domainInput}
          onChange={(event) => setDomainInput(event.target.value)}
          placeholder={mode === "booking_subdomain" ? "brooksplumbing.com" : "www.brooksplumbing.com"}
          disabled={!funded}
          className="mt-3 w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-white disabled:opacity-50"
        />

        {(connectedDomain || dns) && funded ? (
          <div className="mt-4 space-y-3 rounded-xl border border-[#FFE500]/30 bg-[#FFE500]/5 p-3">
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#FFE500]">3-step DNS guide</p>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full border border-white/15 px-2 py-1 font-mono text-[10px] text-white/70">
                {registrar?.label || "Registrar"} detected
              </span>
              {registrar?.dnsSettingsUrl ? (
                <a
                  href={registrar.dnsSettingsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-full border border-[#00ffcc]/40 px-3 py-1 font-mono text-[10px] uppercase text-[#00ffcc]"
                >
                  Open {registrar.label} DNS Settings
                </a>
              ) : null}
            </div>
            {dns ? (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void copyText(dns.name, "Name")}
                  className="rounded-full border border-white/15 px-3 py-1 font-mono text-[10px] text-white/80"
                >
                  Copy Name ({dns.name})
                </button>
                <button
                  type="button"
                  onClick={() => void copyText(dns.target, "Target")}
                  className="rounded-full border border-[#00ffcc]/40 px-3 py-1 font-mono text-[10px] text-[#00ffcc]"
                >
                  Copy Target ({dns.target})
                </button>
              </div>
            ) : null}
            <p className="font-mono text-[11px] text-white/55">
              Status:{" "}
              <span className={statusLabel === "live" ? "text-emerald-300" : "text-[#FFE500]"}>
                {statusLabel === "live" ? "Live & SSL Active" : statusLabel === "pending_dns" ? "Pending DNS" : "Not connected"}
              </span>
              {connectedDomain ? ` · ${connectedDomain}` : null}
            </p>
          </div>
        ) : null}

        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={!funded || domainBusy || !domainInput.trim()}
            onClick={() => void connectDomain()}
            className="rounded-full border border-[#00ffcc]/45 px-4 py-2 font-mono text-[10px] uppercase tracking-[0.12em] text-[#00ffcc] disabled:opacity-50"
          >
            {domainBusy ? "Working…" : "Save Domain & Show DNS"}
          </button>
          <button
            type="button"
            disabled={!funded || domainBusy}
            onClick={() => void checkDomain()}
            className="rounded-full bg-[#FFE500] px-4 py-2 text-sm font-bold text-[#050507] disabled:opacity-50"
          >
            Check Connection & Activate
          </button>
        </div>
        {domainNote ? <p className="mt-2 text-xs text-white/50">{domainNote}</p> : null}
      </div>
    </section>
  );
}