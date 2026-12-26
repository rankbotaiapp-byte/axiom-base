"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { landingPreviewUrl } from "@/lib/axiom/landing-preview";
import type { CommandLeadFilter } from "@/lib/axiom/lead-verification";
import { isPrimeAutopilotReady, isSmsCapableLineType } from "@/lib/axiom/lead-verification";
import { nicheDefaultHeroConfig } from "@/lib/axiom/niche-default-heroes";
import type { DatasetLeadRecord } from "@/lib/axiom/outreach-desk";
import { fetchMasterSession } from "@/lib/axiom/master-session-client";
import { masterDeskError, masterDeskFetch } from "@/lib/axiom/master-desk-client";
import {
  fetchCarouselCommandLeads,
  fetchCarouselNicheCounts,
  MasterDeskUnauthorizedError,
  pullPrimeConversionBatch,
} from "@/lib/axiom/outreach-desk-api";
import { leadHasCustomHeroUpgrade, resolveLeadHeroMedia } from "@/lib/axiom/resolve-lead-hero-media";
import {
  CAROUSEL_NICHE_TABS,
  type CarouselNicheTabId,
} from "@/components/master/zones/carousel-niche-match";

type LeadFilter = "all" | "ready" | "phone" | "clicked" | "claimed";

const PAGE_SIZE = 50;

const STATUS_FILTERS: { id: LeadFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "ready", label: "Ready & Loaded" },
  { id: "phone", label: "Has Phone" },
  { id: "clicked", label: "Clicked" },
  { id: "claimed", label: "Claimed" },
];

function HeroBadge({ lead }: { lead: DatasetLeadRecord }) {
  const upgraded = leadHasCustomHeroUpgrade({
    leadSlug: lead.leadSlug,
    niche: lead.niche,
    tradeType: lead.tradeType,
    tradeLabel: lead.tradeLabel,
    businessName: lead.businessName,
    visualMode: lead.visualMode,
    visualStatus: lead.visualStatus,
    heroImageUrl: lead.heroImageUrl,
    heroVideoUrl: lead.heroVideoUrl,
    customHeroUrl: lead.customHeroUrl,
    customHeroImageUrl: lead.customHeroImageUrl,
    customHeroMp4Url: lead.customHeroMp4Url,
    heroStatus: lead.heroStatus,
  });
  const label = upgraded ? "Custom upgraded" : "Default + overlay";
  const cls = upgraded ? "border-amber-400/40 text-amber-200" : "border-[#00ffcc]/40 text-[#00ffcc]";
  return (
    <span className={`inline-flex rounded border px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider ${cls}`}>
      {label}
    </span>
  );
}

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
    [row.businessName, row.contactPhone || row.phoneE164 || "", row.city, row.state, sequenceLabel(row)]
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

function formatDeskFetchError(err: unknown, fallback: string): string {
  if (err instanceof MasterDeskUnauthorizedError) return err.message;
  if (err instanceof Error) {
    if (/timed out|aborted|abort/i.test(err.message)) {
      return `${err.message} — desk or database may still be warming. Use Retry below.`;
    }
    return err.message;
  }
  return fallback;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Could not read file."));
    reader.readAsDataURL(file);
  });
}

function mergeHeroFromBrowserRow(lead: DatasetLeadRecord, row: Record<string, unknown>): DatasetLeadRecord {
  return {
    ...lead,
    customHeroUrl: String(row.customHeroUrl ?? row.custom_hero_url ?? lead.customHeroUrl ?? ""),
    customHeroImageUrl: String(row.customHeroImageUrl ?? row.custom_hero_image_url ?? lead.customHeroImageUrl ?? ""),
    customHeroMp4Url: String(row.customHeroMp4Url ?? row.custom_hero_mp4_url ?? lead.customHeroMp4Url ?? ""),
    heroOverlayEnabled:
      row.heroOverlayEnabled !== undefined ? Boolean(row.heroOverlayEnabled) : lead.heroOverlayEnabled,
    heroStatus: String(row.heroStatus ?? row.hero_status ?? lead.heroStatus ?? ""),
    heroImageUrl: String(row.heroImageUrl ?? row.hero_image_url ?? lead.heroImageUrl ?? ""),
    heroVideoUrl: String(row.heroVideoUrl ?? row.hero_video_url ?? lead.heroVideoUrl ?? ""),
  };
}

export function MasterZone4NichePuller() {
  const [niche, setNiche] = useState<CarouselNicheTabId>("plumbing");
  const [status, setStatus] = useState<LeadFilter>("all");
  const [rows, setRows] = useState<DatasetLeadRecord[]>([]);
  const [nicheCounts, setNicheCounts] = useState<Partial<Record<CarouselNicheTabId, number>>>({});
  const [genericGuideCount, setGenericGuideCount] = useState<number | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [authExpired, setAuthExpired] = useState(false);
  const [sessionReady, setSessionReady] = useState(false);
  const [drawerLeadId, setDrawerLeadId] = useState<string | null>(null);
  const [heroBusy, setHeroBusy] = useState(false);
  const [countsError, setCountsError] = useState<string | null>(null);
  const [leadsError, setLeadsError] = useState<string | null>(null);
  const [countsLoading, setCountsLoading] = useState(false);
  const [leadsLoading, setLeadsLoading] = useState(false);
  const [countsReady, setCountsReady] = useState(false);
  const [sessionCheckDone, setSessionCheckDone] = useState(false);

  const tab = CAROUSEL_NICHE_TABS.find((t) => t.id === niche) ?? CAROUSEL_NICHE_TABS[4]!;

  const loadCounts = useCallback(async () => {
    setCountsLoading(true);
    setCountsError(null);
    setCountsReady(false);
    try {
      const payload = await fetchCarouselNicheCounts();
      setNicheCounts(payload.counts);
      setGenericGuideCount(payload.genericGuideFallback ?? null);
      setAuthExpired(false);
      setCountsReady(true);
    } catch (err) {
      if (err instanceof MasterDeskUnauthorizedError) {
        setAuthExpired(true);
        setNicheCounts({});
        setGenericGuideCount(null);
        setCountsError(null);
        setCountsReady(false);
        return;
      }
      setCountsError(formatDeskFetchError(err, "Could not load niche counts."));
      setNicheCounts({});
      setGenericGuideCount(null);
      setCountsReady(false);
    } finally {
      setCountsLoading(false);
    }
  }, []);

  const load = useCallback(
    async (cursor?: string | null, append = false) => {
      setLeadsLoading(true);
      if (!append) setLeadsError(null);
      const apiFilter: CommandLeadFilter = status === "ready" ? "prime" : status === "phone" ? "needs_phone" : "all";
      try {
        const page = await fetchCarouselCommandLeads(tab.carousel, apiFilter, {
          limit: PAGE_SIZE,
          cursor: cursor ?? null,
        });
        setAuthExpired(false);
        setLeadsError(null);
        const filtered = applyStatusFilter(page.leads, status);
        setRows((prev) => (append ? [...prev, ...filtered] : filtered));
        setNextCursor(page.nextCursor);
      } catch (err) {
        if (err instanceof MasterDeskUnauthorizedError) {
          setAuthExpired(true);
          setRows([]);
          setNextCursor(null);
          setLeadsError(null);
          return;
        }
        setLeadsError(formatDeskFetchError(err, "Could not load leads."));
        if (!append) {
          setRows([]);
          setNextCursor(null);
        }
      } finally {
        setLeadsLoading(false);
      }
    },
    [status, tab.carousel],
  );

  const retryAll = useCallback(() => {
    void loadCounts();
    void load(null, false);
  }, [load, loadCounts]);

  useEffect(() => {
    let cancelled = false;
    void fetchMasterSession()
      .then((session) => {
        if (!cancelled) {
          setSessionReady(session.attached);
          setSessionCheckDone(true);
        }
        if (!session.attached) {
          setNote("Attach master session (Master Gate key or localhost auto-attach) to load leads.");
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setSessionReady(false);
          setSessionCheckDone(true);
          setNote(formatDeskFetchError(err, "Master session check failed."));
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!sessionReady) return;
    void loadCounts();
  }, [loadCounts, sessionReady]);

  useEffect(() => {
    if (!sessionReady || authExpired) return;
    setRows([]);
    void load(null, false).catch(() => undefined);
  }, [load, sessionReady, authExpired, niche, status]);

  const drawerLead = useMemo(() => rows.find((r) => r.id === drawerLeadId) ?? null, [drawerLeadId, rows]);

  const visible = rows;

  async function loadBatch(leadId: string) {
    setBusy(leadId);
    setNote("");
    try {
      const batchNiche =
        tab.carousel === "plumbing" || tab.carousel === "electrical" || tab.carousel === "hvac"
          ? tab.carousel
          : ("all" as const);
      const result = await pullPrimeConversionBatch({
        niche: batchNiche,
        leadIds: [leadId],
        queueOutreach: true,
        assignFallback: true,
      });
      setNote(`Queued ${result.queued} lead${result.queued === 1 ? "" : "s"} for outreach.`);
      await load(null, false);
    } catch (err) {
      setNote(err instanceof Error ? err.message : "Batch load failed.");
    } finally {
      setBusy(null);
    }
  }

  async function postHeroAction(
    action: "reset-hero" | "hero-overlay" | "assign-hero",
    leadId: string,
    extra?: Record<string, unknown>,
  ) {
    setHeroBusy(true);
    try {
      const res = await masterDeskFetch("/api/master/dataset-browser", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, leadId, ...extra }),
      });
      if (res.status === 401) {
        setAuthExpired(true);
        return;
      }
      if (!res.ok) throw new Error(await masterDeskError(res));
      const data = (await res.json()) as { row: Record<string, unknown> };
      setRows((prev) =>
        prev.map((r) => (r.id === leadId ? mergeHeroFromBrowserRow(r, data.row) : r)),
      );
      setNote(`Hero updated.`);
    } catch (err) {
      setNote(err instanceof Error ? err.message : "Hero update failed.");
    } finally {
      setHeroBusy(false);
    }
  }

  async function uploadHero(leadId: string, file: File) {
    setHeroBusy(true);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const res = await masterDeskFetch("/api/master/dataset-browser", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "upload-hero", leadId, dataUrl, fileName: file.name }),
      });
      if (res.status === 401) {
        setAuthExpired(true);
        return;
      }
      if (!res.ok) throw new Error(await masterDeskError(res));
      const data = (await res.json()) as { row: Record<string, unknown> };
      setRows((prev) => prev.map((r) => (r.id === leadId ? mergeHeroFromBrowserRow(r, data.row) : r)));
      setNote("Hero upgraded.");
    } catch (err) {
      setNote(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setHeroBusy(false);
    }
  }

  return (
    <section
      className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:p-5"
      data-zone4-ready={countsReady || countsError != null ? "1" : "0"}
      data-zone4-leads-ready={visible.length > 0 || leadsError != null ? "1" : "0"}
    >
      <h2 className="text-sm font-semibold text-white/90">Niche list puller</h2>
      <p className="mt-1 text-xs text-white/45">
        Unclaimed inventory from the full preloaded dataset — eight carousel trades, 50 per page.
      </p>

      {authExpired ? (
        <p className="mt-3 rounded-lg border border-[#ff2a3d]/40 bg-[#ff2a3d]/10 px-3 py-2 text-xs text-[#ff9aa3]">
          Session expired — unlock Master Gate
        </p>
      ) : null}

      {sessionCheckDone && !sessionReady && !authExpired ? (
        <div className="mt-3 rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-100">
          <p>Master session not attached — inventory will not load.</p>
          <button type="button" className="mt-2 underline" onClick={() => window.location.reload()}>
            Reload after unlocking Master Gate
          </button>
        </div>
      ) : null}

      {countsError ? (
        <div className="mt-3 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-100">
          <p>Inventory counts failed: {countsError}</p>
          <button type="button" className="mt-2 underline" onClick={() => void loadCounts()}>
            Retry counts
          </button>
        </div>
      ) : null}

      {leadsError ? (
        <div className="mt-3 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-100">
          <p>Lead pull failed: {leadsError}</p>
          <button type="button" className="mt-2 underline" onClick={() => void load(null, false)}>
            Retry leads
          </button>
        </div>
      ) : null}

      <div className="mt-4 flex flex-wrap gap-2">
        {CAROUSEL_NICHE_TABS.map((t) => {
          const pill =
            countsError != null
              ? "!"
              : countsLoading || !countsReady
                ? "…"
                : t.id === "generic_guide"
                  ? String(genericGuideCount ?? 0)
                  : String(nicheCounts[t.id] ?? 0);
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setNiche(t.id)}
              className={`rounded-full border px-3 py-1.5 text-xs ${
                niche === t.id ? "border-[#00ffcc] bg-[#00ffcc]/10 text-[#00ffcc]" : "border-white/15 text-white/55"
              }`}
            >
              {t.label}
              <span className="ml-1 text-white/35">({pill})</span>
            </button>
          );
        })}
      </div>

      {!countsError && genericGuideCount != null && genericGuideCount > 0 ? (
        <p className="mt-2 text-[11px] text-white/40">
          Generic outdoor guides use `/media/guide-fallback-hero-animation.mp4` until upgraded —{" "}
          <span className="font-mono text-white/55">{genericGuideCount.toLocaleString()}</span> unclaimed (
          <button type="button" className="text-[#00ffcc] underline" onClick={() => setNiche("generic_guide")}>
            open tab
          </button>
          ).
        </p>
      ) : null}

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

      {note && !authExpired ? <p className="mt-3 text-xs text-white/55">{note}</p> : null}

      <div className="mt-4 overflow-x-auto rounded-xl border border-white/10">
        <table className="min-w-full text-left text-sm">
          <thead className="border-b border-white/10 bg-black/40 text-xs text-white/45">
            <tr>
              <th className="px-3 py-2 font-medium">Business</th>
              <th className="px-3 py-2 font-medium">Hero</th>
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
                <td className="px-3 py-2">
                  <HeroBadge lead={lead} />
                </td>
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
                    <ActionBtn label="Upgrade hero" onClick={() => setDrawerLeadId(lead.id)} />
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
        {leadsLoading && !visible.length ? (
          <p className="px-3 py-6 text-sm text-white/40">Loading leads…</p>
        ) : null}
        {!visible.length &&
        !authExpired &&
        !leadsError &&
        !leadsLoading &&
        countsError == null &&
        countsReady &&
        sessionReady ? (
          <p className="px-3 py-6 text-sm text-white/40">No leads match this niche and filter yet.</p>
        ) : null}
      </div>

      {(countsError || leadsError) && !authExpired ? (
        <button
          type="button"
          className="mt-3 rounded-full border border-white/25 px-4 py-2 text-xs text-white/70"
          onClick={() => retryAll()}
        >
          Retry all
        </button>
      ) : null}

      {nextCursor && !authExpired && !leadsError ? (
        <button
          type="button"
          className="mt-3 rounded-full border border-[#00ffcc]/35 px-4 py-2 text-xs text-[#00ffcc]"
          onClick={() => void load(nextCursor, true)}
        >
          Load next {PAGE_SIZE}
        </button>
      ) : null}

      <button
        type="button"
        disabled={!visible.length}
        onClick={() => exportCsv(visible, tab.label)}
        className="mt-3 ml-2 rounded-full border border-white/20 px-4 py-2 text-xs text-white/70 disabled:opacity-40"
      >
        Export CSV
      </button>

      {drawerLead ? (
        <HeroUpgradeDrawer
          lead={drawerLead}
          busy={heroBusy}
          onClose={() => setDrawerLeadId(null)}
          onOverlay={(enabled) => void postHeroAction("hero-overlay", drawerLead.id, { enabled })}
          onReset={() => void postHeroAction("reset-hero", drawerLead.id)}
          onUpload={(file) => void uploadHero(drawerLead.id, file)}
        />
      ) : null}
    </section>
  );
}

function HeroUpgradeDrawer({
  lead,
  busy,
  onClose,
  onOverlay,
  onReset,
  onUpload,
}: {
  lead: DatasetLeadRecord;
  busy: boolean;
  onClose: () => void;
  onOverlay: (enabled: boolean) => void;
  onReset: () => void;
  onUpload: (file: File) => void;
}) {
  const resolved = resolveLeadHeroMedia({
    leadSlug: lead.leadSlug,
    niche: lead.niche,
    tradeType: lead.tradeType,
    tradeLabel: lead.tradeLabel,
    businessName: lead.businessName,
    phone: lead.contactPhone,
    visualMode: lead.visualMode,
    visualStatus: lead.visualStatus,
    heroImageUrl: lead.heroImageUrl,
    heroVideoUrl: lead.heroVideoUrl,
    customHeroUrl: lead.customHeroUrl,
    customHeroImageUrl: lead.customHeroImageUrl,
    customHeroMp4Url: lead.customHeroMp4Url,
    heroOverlayEnabled: lead.heroOverlayEnabled,
    heroStatus: lead.heroStatus,
  });
  const cfg = nicheDefaultHeroConfig(lead.tradeType, lead.tradeLabel);
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const videoSrc = resolved.videoUrl.startsWith("http") ? resolved.videoUrl : `${origin}${resolved.videoUrl}`;
  const stillSrc = resolved.stillUrl.startsWith("http") ? resolved.stillUrl : `${origin}${resolved.stillUrl}`;

  return (
    <div className="fixed inset-0 z-[80] flex justify-end bg-black/60" role="presentation" onClick={onClose}>
      <aside
        className="flex h-full w-full max-w-md flex-col border-l border-[#00ffcc]/20 bg-[#050507] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-white/10 p-5">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#00ffcc]">Upgrade hero</p>
            <h3 className="mt-1 text-lg font-semibold text-white">{lead.businessName}</h3>
            <p className="font-mono text-[11px] text-white/45">{lead.leadSlug}</p>
            <div className="mt-2">
              <HeroBadge lead={lead} />
            </div>
          </div>
          <button type="button" className="font-mono text-xs text-white/50" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-5">
          <p className="font-mono text-[10px] uppercase text-white/40">Live hero preview</p>
          <div className="relative mt-2 aspect-video overflow-hidden rounded-xl border border-white/10 bg-black">
            {resolved.videoUrl ? (
              <video
                className="h-full w-full object-cover"
                src={videoSrc}
                poster={stillSrc || cfg.posterUrl}
                autoPlay
                muted
                loop
                playsInline
              />
            ) : (
              <img src={stillSrc || cfg.posterUrl} alt="" className="h-full w-full object-cover" />
            )}
            {resolved.overlay ? (
              <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent p-3 text-center">
                <p className="text-sm font-semibold text-white">{lead.businessName}</p>
                <p className="font-mono text-[11px] text-[#00ffcc]">{lead.contactPhone}</p>
              </div>
            ) : null}
          </div>

          <label className="mt-5 flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-white/10 bg-black/40 px-3 py-2">
            <span className="text-xs text-white/70">Show business name &amp; phone overlay</span>
            <input
              type="checkbox"
              className="h-4 w-4 accent-[#00ffcc]"
              checked={lead.heroOverlayEnabled !== false}
              disabled={busy}
              onChange={(e) => onOverlay(e.target.checked)}
            />
          </label>

          <label className="mt-4 flex cursor-pointer flex-col gap-2 rounded-lg border border-dashed border-[#00ffcc]/35 px-3 py-3 font-mono text-[10px] uppercase tracking-wide text-[#00ffcc]">
            Upload hero (.png, .jpg, .webp, .mp4)
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,video/mp4"
              className="hidden"
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onUpload(file);
                e.target.value = "";
              }}
            />
          </label>

          <button
            type="button"
            disabled={busy}
            className="mt-5 w-full rounded-lg border border-white/15 px-3 py-2 text-sm text-white/70 hover:border-white/30"
            onClick={onReset}
          >
            Reset to niche default
          </button>
        </div>
      </aside>
    </div>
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