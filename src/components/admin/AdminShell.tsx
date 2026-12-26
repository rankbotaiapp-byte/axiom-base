"use client";

import { useEffect, useState, type ReactNode } from "react";
import type { OperatorDeskPayload } from "@/lib/axiom/operator-desk-types";
import { parseOwnerDeskMode, type OwnerDeskMode } from "@/lib/axiom/owner-desk-pulse";
import { FounderWelcomeModal } from "@/components/admin/FounderWelcomeModal";
import { OwnerDeskNav } from "@/components/admin/OwnerDeskNav";
import { OwnerDeskOverview } from "@/components/admin/OwnerDeskOverview";
import { OwnerHeroWorkspace } from "@/components/admin/OwnerHeroWorkspace";
import { OwnerServicesWorkspace } from "@/components/admin/OwnerServicesWorkspace";
import { OwnerAccountsWorkspace } from "@/components/admin/OwnerAccountsWorkspace";
import { OwnerProofWorkspace } from "@/components/admin/OwnerProofWorkspace";
import { formatPipelineDollars, metricsFromAppointments } from "@/lib/axiom/cha-ching-metrics";
import { AxiomTelemetryProvider } from "@/context/AxiomTelemetryContext";

export type OpData = OperatorDeskPayload;

/** Shop-owner desk: live pulse by default; customization lives in isolated topic views. */
export function AdminShell({
  data,
  readonly,
  routePrefix = "",
}: {
  data: OpData;
  readonly: boolean;
  onReload?: () => void;
  /** `t` serves links under `/t/{slug}` (tenant unlock path). */
  routePrefix?: "" | "t";
}) {
  return (
    <AxiomTelemetryProvider shopId={data.shop.slug}>
      <AdminShellInner data={data} readonly={readonly} routePrefix={routePrefix} />
    </AxiomTelemetryProvider>
  );
}

function readDeskMode(): OwnerDeskMode {
  if (typeof window === "undefined") return "overview";
  return parseOwnerDeskMode(new URLSearchParams(window.location.search).get("desk"));
}

function AdminShellInner({
  data,
  readonly,
  routePrefix,
}: {
  data: OpData;
  readonly: boolean;
  routePrefix: "" | "t";
}) {
  const shopBase = routePrefix === "t" ? `/t/${data.shop.slug}` : `/${data.shop.slug}`;
  const billingStatus = (data.billing?.status || "").toLowerCase();
  const billingWarn = billingStatus === "past_due" || billingStatus === "canceled" || billingStatus === "unpaid";
  const roi = metricsFromAppointments(data.appointments, data.services, data.billing);
  const [socialFunded, setSocialFunded] = useState(false);
  const [mode, setMode] = useState<OwnerDeskMode>("overview");

  useEffect(() => {
    setMode(readDeskMode());
  }, []);

  useEffect(() => {
    void fetch(`/api/tenant/social-autopilot?slug=${encodeURIComponent(data.shop.slug)}`)
      .then(async (res) => (res.ok ? ((await res.json()) as { locked?: boolean }) : null))
      .then((body) => setSocialFunded(Boolean(body && body.locked === false)))
      .catch(() => undefined);
  }, [data.shop.slug]);

  function changeMode(next: OwnerDeskMode) {
    setMode(next);
    const url = new URL(window.location.href);
    if (next === "overview") url.searchParams.delete("desk");
    else url.searchParams.set("desk", next);
    window.history.replaceState({}, "", `${url.pathname}${url.search}`);
  }

  return (
    <main className="min-h-dvh overflow-x-hidden bg-[#050507] text-[#f4f7fb]">
      <div className="mx-auto grid max-w-[1400px] gap-6 px-3 py-6 pb-24 sm:px-4 lg:px-6">
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3">
          <div className="min-w-0">
            <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#00f2fe]">Shop desk</p>
            <h1 className="truncate text-xl font-semibold">{data.shop.name}</h1>
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-white/50">
              {readonly ? "Preview mode" : "Owner mode"} · {data.shop.niche || "contractor"}
              {billingStatus ? (
                <span className={billingWarn ? " text-[#ff2a3d]" : " text-[#00f2fe]"}> · Billing {data.billing?.status}</span>
              ) : null}
              <span className=" text-[#00ffcc]">
                {" "}
                · Net ROI {formatPipelineDollars(roi.netRoiCents)}
              </span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <DeskLink href={shopBase}>View page</DeskLink>
            <DeskLink href={`${shopBase}/admin/billing`}>Billing</DeskLink>
            <DeskLink href={`${shopBase}/admin/autopilot`}>Autopilot</DeskLink>
          </div>
        </header>
        <OwnerDeskNav mode={mode} onChange={changeMode} />
        {mode === "overview" ? <OwnerDeskOverview slug={data.shop.slug} /> : null}
        {mode === "hero" ? <OwnerHeroWorkspace slug={data.shop.slug} /> : null}
        {mode === "services" ? <OwnerServicesWorkspace slug={data.shop.slug} readonly={readonly} /> : null}
        {mode === "accounts" ? (
          <OwnerAccountsWorkspace
            slug={data.shop.slug}
            shopId={data.shop.id}
            shopName={data.shop.name}
            readonly={readonly}
            funded={socialFunded || billingStatus === "active"}
          />
        ) : null}
        {mode === "proof" ? (
          <OwnerProofWorkspace slug={data.shop.slug} shopId={data.shop.id} readonly={readonly} />
        ) : null}
      </div>
      <FounderWelcomeModal
        shopSlug={data.shop.slug}
        shopName={data.shop.name}
        ownerName={data.shop.name}
        niche={data.shop.niche || data.shop.customNiche || "contractor"}
        address={data.shop.address}
        readonly={readonly}
      />
    </main>
  );
}

function DeskLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      className="inline-flex min-h-9 items-center rounded-full border border-white/15 bg-white/[0.03] px-3 font-mono text-[10px] uppercase tracking-[0.12em] text-white/70 transition hover:border-[#00f2fe]/40 hover:text-white"
    >
      {children}
    </a>
  );
}
