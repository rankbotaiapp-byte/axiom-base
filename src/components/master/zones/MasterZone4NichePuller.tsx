"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { landingPreviewUrl } from "@/lib/axiom/landing-preview";
import type { CommandLeadFilter } from "@/lib/axiom/lead-verification";
import { isPrimeAutopilotReady, isSmsCapableLineType } from "@/lib/axiom/lead-verification";
import type { DatasetLeadRecord } from "@/lib/axiom/outreach-desk";
import { fetchCommandLeads, pullPrimeConversionBatch } from "@/lib/axiom/outreach-desk-api";
import {
  CAROUSEL_NICHE_TABS,
  leadMatchesCarouselNiche,
  type CarouselNicheTabId,
} from "@/components/master/zones/carousel-niche-match";

type LeadFilter = "all" | "ready" | "phone" | "clicked" | "claimed";

const STATUS_FILTERS: { id: LeadFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "ready", label: "Ready & Loaded" },
  { id: "phone", label: "Has Phone" },
  { id: "clicked", label: "Clicked" },
  { id: "claimed", label: "Claimed" },
];

function sequenceLabel(lead: DatasetLeadRecord): string {
  if (lead.claimed) return "Claimed";
  if (isPrimeAutopilotReady(lead)) return "Ready to load";
  if (isSmsCapableLineType(String(lead.lineType ?? ""))) return "Phone verified";
  if (lead.heroImageStatus === "valid") return "Preview ready";
  return "Loaded";
}

function applyStatusFilter(leads: DatasetLeadRecord[], filter: LeadFilter): DatasetLeadRecord[] {
  if (filter === "claimed") return leads.filter((row) => row.claimed);
  if (filter === "ready") return leads.filter((row) => isPrimeAutopilotReady(row));
  if (filter === "phone") {
    return leads.filter(
      (row) =>
        String(row.contactPhone ?? "").replace(/\D/g, "").length >= 10 ||
        isSmsCapableLineType(String(row.lineType ?? "")),
    );
  }
  if (filter === "clicked") {
    return leads.filter((row) => row.heroImageStatus === "valid" || (row.primeScore ?? 0) >= 40);
  }
  return leads;
}

function exportCsv(leads: DatasetLeadRecord[], nicheLabel: string) {
  const header = ["business", "phone", "city", "state", "sequence"];
  const lines = leads.map((row) =>
    [
      row.businessName,
      row.contactPhone || row.phoneE164 || "",
      row.city,
      row.state,
      sequenceLabel(row),
    ]
      .map((cell) => `"${String(cell).replace(/"/g, '""')}"`)
      .join(","),
  );
  const blob = new Blob([[header.join(","), ...lines].join("\n")], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `axiom-${nicheLabel.toLowerCase().replace(/\s+/g, "-")}-leads.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function MasterZone4NichePuller() {
  const [niche, setNiche] = useState<CarouselNicheTabId>("plumbing");
  const [status, setStatus] = useState<LeadFilter>("all");
  const [rows, setRows] = useState<DatasetLeadRecord[]>([]);
  const [countPool, setCountPool] = useState<DatasetLeadRecord[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState("");

  const tab = CAROUSEL_NICHE_TABS.find((t) => t.id === niche) ?? CAROUSEL_NICHE_TABS[4]!;

  const load = useCallback(async () => {
    const apiFilter: CommandLeadFilter = status === "ready" ? "prime" : status === "phone" ? "needs_phone" : "all";
    const raw = await fetchCommandLeads(apiFilter, 120, { niche: tab.apiNiche });
    const inNiche = raw.filter((lead) => leadMatchesCarouselNiche(lead, niche));
    setRows(applyStatusFilter(inNiche, status));
  }, [niche, status, tab.apiNiche]);

  useEffect(() => {
    void load().catch((err) => setNote(err instanceof Error ? err.message : "Could not load leads."));
  }, [load]);

  useEffect(() => {
    void fetchCommandLeads("all", 120, { niche: "all" })
      .then(setCountPool)
      .catch(() => setCountPool([]));
  }, []);

  const counts = useMemo(() => {
    const bucket = Object.fromEntries(CAROUSEL_NICHE_TABS.map((t) => [t.id, 0])) as Record<
      CarouselNicheTabId,
      number
    >;
    for (const lead of countPool) {
      for (const t of CAROUSEL_NICHE_TABS) {
        if (leadMatchesCarouselNiche(lead, t.id)) bucket[t.id] += 1;
      }
    }
    return bucket;
  }, [countPool]);

  const visible = rows;

  async function loadBatch(leadId: string) {
    setBusy(leadId);
    setNote("");
    try {
      const batchNiche = tab.apiNiche === "all" ? ("plumbing" as const) : tab.apiNiche;
      const result = await pullPrimeConversionBatch({
        niche: batchNiche,
        leadIds: [leadId],
        queueOutreach: true,
        assignFallback: true,
      });
      setNote(`Queued ${result.queued} lead${result.queued === 1 ? "" : "s"} for outreach.`);
      await load();
    } catch (err) {
      setNote(err instanceof Error ? err.message : "Batch load failed.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:p-5">
      <h2 className="text-sm font-semibold text-white/90">Niche list puller</h2>
      <p className="mt-1 text-xs text-white/45">Same lead desk query — filtered to the eight carousel trades.</p>

      <div className="mt-4 flex flex-wrap gap-2">
        {CAROUSEL_NICHE_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setNiche(t.id)}
            className={`rounded-full border px-3 py-1.5 text-xs ${
              niche === t.id ? "border-[#00ffcc] bg-[#00ffcc]/10 text-[#00ffcc]" : "border-white/15 text-white/55"
            }`}
          >
            {t.label}
            <span className="ml-1 text-white/35">({counts[t.id] ?? 0})</span>
          </button>
        ))}
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        {STATUS_FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setStatus(f.id)}
            className={`rounded-full border px-3 py-1 text-[11px] ${
              status === f.id ? "border-[#FFE500]/60 text-[#FFE500]" : "border-white/12 text-white/45"
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {note ? <p className="mt-3 text-xs text-white/55">{note}</p> : null}

      <div className="mt-4 overflow-x-auto rounded-xl border border-white/10">
        <table className="min-w-full text-left text-sm">
          <thead className="border-b border-white/10 bg-black/40 text-xs text-white/45">
            <tr>
              <th className="px-3 py-2 font-medium">Business</th>
              <th className="px-3 py-2 font-medium">Phone</th>
              <th className="px-3 py-2 font-medium">City</th>
              <th className="px-3 py-2 font-medium">Sequence</th>
              <th className="px-3 py-2 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((lead) => (
              <tr key={lead.id} className="border-b border-white/5">
                <td className="px-3 py-2 text-white/90">{lead.businessName}</td>
                <td className="px-3 py-2 font-mono text-xs text-white/65">{lead.contactPhone || lead.phoneE164 || "—"}</td>
                <td className="px-3 py-2 text-white/65">
                  {lead.city}
                  {lead.state ? `, ${lead.state}` : ""}
                </td>
                <td className="px-3 py-2 text-white/55">{sequenceLabel(lead)}</td>
                <td className="px-3 py-2">
                  <div className="flex flex-wrap gap-1.5">
                    <ActionBtn
                      label="Preview storefront"
                      onClick={() => {
                        const url = landingPreviewUrl(window.location.origin, {
                          businessName: lead.businessName,
                          phone: lead.contactPhone,
                          city: lead.city,
                          trade: lead.tradeType,
                          leadId: lead.id,
                        });
                        window.open(url, "_blank", "noopener,noreferrer");
                      }}
                    />
                    <ActionBtn
                      label="Load into batch"
                      disabled={busy === lead.id}
                      onClick={() => void loadBatch(lead.id)}
                    />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!visible.length ? <p className="px-3 py-6 text-sm text-white/40">No leads match this niche and filter yet.</p> : null}
      </div>

      <button
        type="button"
        disabled={!visible.length}
        onClick={() => exportCsv(visible, tab.label)}
        className="mt-3 rounded-full border border-white/20 px-4 py-2 text-xs text-white/70 disabled:opacity-40"
      >
        Export CSV
      </button>
    </section>
  );
}

function ActionBtn({
  label,
  onClick,
  disabled,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="rounded-md border border-[#00ffcc]/35 px-2 py-1 text-[10px] text-[#00ffcc] disabled:opacity-40"
    >
      {label}
    </button>
  );
}