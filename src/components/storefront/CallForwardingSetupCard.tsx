"use client";

import { useCallback, useEffect, useState } from "react";
import { conditionalForwardingCodes } from "@/lib/axiom/test-drive";

type CallForwardingSetupCardProps = {
  slug: string;
  businessName: string;
  className?: string;
};

export function CallForwardingSetupCard({ slug, businessName, className = "" }: CallForwardingSetupCardProps) {
  const [display, setDisplay] = useState("Provisioning…");
  const [e164, setE164] = useState("");
  const [copied, setCopied] = useState("");

  useEffect(() => {
    let active = true;
    void fetch(`/api/storefront/business-number?slug=${encodeURIComponent(slug)}`)
      .then((res) => res.json())
      .then((body: { display?: string; e164?: string }) => {
        if (!active) return;
        setDisplay(body.display || "Provisioning…");
        setE164(body.e164 || "");
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [slug]);

  const codes = e164 ? conditionalForwardingCodes(e164) : null;

  const copy = useCallback(async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
      window.setTimeout(() => setCopied(""), 2000);
    } catch {
      /* ignore */
    }
  }, []);

  const tel = e164 ? `tel:${e164}` : undefined;

  return (
    <section
      className={`rounded-2xl border border-white/10 bg-white/5 p-4 backdrop-blur-md ${className}`}
      aria-label="Missed-call forwarding"
      data-testid="call-forwarding-setup"
    >
      <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#00f2fe]">Zero-porting rescue</p>
      <h3 className="mt-1 text-lg font-semibold text-white">Missed-call forwarding</h3>
      <p className="mt-1 text-sm text-white/70">
        Keep your cell number. Forward unanswered calls to your Axiom dispatch line for {businessName}.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {tel ? (
          <a href={tel} className="rounded-full bg-[#00ffcc] px-4 py-2 text-sm font-semibold text-[#050507]">
            Call {display}
          </a>
        ) : (
          <span className="text-sm text-white/55">{display}</span>
        )}
      </div>
      {codes ? (
        <div className="mt-4 grid gap-3 text-sm">
          <div className="rounded-xl border border-white/10 bg-[#050507]/80 p-3">
            <p className="font-medium text-white">AT&amp;T / T-Mobile</p>
            <p className="mt-1 text-white/60">Enable: dial {codes.attTmobileEnable}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <a href={`tel:${encodeURIComponent(codes.attTmobileEnable)}`} className="rounded-full border border-white/20 px-3 py-1 text-xs">
                Dial enable
              </a>
              <button type="button" onClick={() => void copy("att", codes.attTmobileEnable)} className="rounded-full border border-white/20 px-3 py-1 text-xs">
                {copied === "att" ? "Copied" : "Copy enable"}
              </button>
              <a href={`tel:${encodeURIComponent(codes.attTmobileDisable)}`} className="rounded-full border border-white/20 px-3 py-1 text-xs">
                Disable (##61#)
              </a>
            </div>
          </div>
          <div className="rounded-xl border border-white/10 bg-[#050507]/80 p-3">
            <p className="font-medium text-white">Verizon</p>
            <p className="mt-1 text-white/60">Enable: dial {codes.verizonEnable}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <a href={`tel:${encodeURIComponent(codes.verizonEnable)}`} className="rounded-full border border-white/20 px-3 py-1 text-xs">
                Dial enable
              </a>
              <button type="button" onClick={() => void copy("vz", codes.verizonEnable)} className="rounded-full border border-white/20 px-3 py-1 text-xs">
                {copied === "vz" ? "Copied" : "Copy enable"}
              </button>
              <a href={`tel:${encodeURIComponent(codes.verizonDisable)}`} className="rounded-full border border-white/20 px-3 py-1 text-xs">
                Disable (*73)
              </a>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}