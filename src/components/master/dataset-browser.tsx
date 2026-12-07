"use client";

import { useCallback, useMemo, useState, type ReactNode } from "react";
import {
  nicheDefaultHeroConfig,
  plumbingNightPreviewUrl,
} from "@/lib/axiom/niche-default-heroes";
import type { HeroStatus, HeroQueueTrack } from "@/lib/axiom/lead-hero-routing";
import { heroQueueTrack, heroQueueTrackLabel } from "@/lib/axiom/lead-hero-routing";
import {
  DATASET_BROWSER_NICHES,
  DATASET_IMAGE_TABS,
  DATASET_PULL_LIMIT,
  US_STATE_OPTIONS,
  type DatasetBrowserNicheId,
  type DatasetImageTabId,
} from "@/lib/axiom/dataset-browser-desk";
import { masterDeskFetch, masterDeskError } from "@/lib/axiom/master-desk-client";

type BrowserRow = {
  id: string;
  leadSlug: string;
  businessName: string;
  tradeType: string;
  tradeLabel: string;
  contactPhone: string;
  city: string;
  county: string;
  state: string;
  hasWebImages: boolean;
  hasStorefront: boolean;
  heroStatus: HeroStatus | "";
  customHeroUrl: string;
  heroImageUrl: string;
  heroVideoUrl: string;
  datasetImages: string[];
  previewUrl: string;
};

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Could not read file."));
    reader.readAsDataURL(file);
  });
}

function Badge({ tone, children }: { tone: "ok" | "warn" | "muted"; children: ReactNode }) {
  const cls =
    tone === "ok"
      ? "border-[#00ffcc]/40 text-[#00ffcc]"
      : tone === "warn"
        ? "border-amber-400/40 text-amber-200"
        : "border-white/15 text-white/55";
  return (
    <span className={`inline-flex rounded border px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider ${cls}`}>
      {children}
    </span>
  );
}

export function DatasetBrowser({ attached = false }: { attached?: boolean }) {
  const [state, setState] = useState("");
  const [niche, setNiche] = useState<DatasetBrowserNicheId | "">("");
  const [imageTab, setImageTab] = useState<DatasetImageTabId>("no_image");
  const [rows, setRows] = useState<BrowserRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [drawerId, setDrawerId] = useState<string | null>(null);
  const [pulled, setPulled] = useState(false);

  const drawer = useMemo(() => rows.find((r) => r.id === drawerId) ?? null, [drawerId, rows]);
  const canPull = Boolean(state && niche);
  const tabMeta = DATASET_IMAGE_TABS.find((t) => t.id === imageTab);

  const pull = useCallback(async () => {
    if (!attached || !state || !niche) return;
    setBusy(true);
    setNote("");
    try {
      const params = new URLSearchParams({
        state: state.trim(),
        niche: niche.trim(),
        imageTab,
        limit: String(DATASET_PULL_LIMIT),
      });
      const res = await masterDeskFetch(`/api/master/dataset-browser?${params}`);
      if (!res.ok) throw new Error(await masterDeskError(res));
      const data = (await res.json()) as { rows: BrowserRow[] };
      setRows(data.rows);
      setPulled(true);
      setNote(`Pulled ${data.rows.length} leads (max ${DATASET_PULL_LIMIT}).`);
    } catch (err) {
      setNote(err instanceof Error ? err.message : "Pull failed.");
    } finally {
      setBusy(false);
    }
  }, [attached, imageTab, niche, state]);

  async function uploadHero(leadId: string, file: File) {
    setBusy(true);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const res = await masterDeskFetch("/api/master/dataset-browser", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "upload-hero", leadId, dataUrl, fileName: file.name }),
      });
      if (!res.ok) throw new Error(await masterDeskError(res));
      const data = (await res.json()) as { row: BrowserRow };
      setRows((prev) => prev.map((r) => (r.id === data.row.id ? data.row : r)));
      setNote(`Hero upgraded · ${data.row.leadSlug}`);
    } catch (err) {
      setNote(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setBusy(false);
    }
  }

  function previewFrame(row: BrowserRow): string {
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    const cfg = nicheDefaultHeroConfig(row.tradeType, row.tradeLabel);
    if (cfg.plumbingNightDemo) {
      return plumbingNightPreviewUrl(origin, row.businessName, row.contactPhone);
    }
    const src = row.customHeroUrl || row.heroVideoUrl || cfg.videoUrl;
    return src.startsWith("http") ? src : `${origin}${src}`;
  }

  const thumb = (row: BrowserRow) =>
    row.datasetImages[0] || row.heroImageUrl || row.customHeroUrl || "";

  if (!attached) {
    return (
      <p className="text-sm text-white/55">Attach the master session to browse preloaded leads.</p>
    );
  }

  return (
    <section className="rounded-2xl border border-white/10 bg-white/[0.04] p-5 backdrop-blur-xl">
      <h2 className="font-mono text-[11px] uppercase tracking-[0.18em] text-white/50">Autopilot leads & dataset</h2>
      <p className="mt-2 max-w-2xl text-sm text-white/65">
        Pick a state and niche, then pull up to fifty rows. Split by image track — upgrade heroes or confirm default loops.
      </p>

      <div className="mt-4 flex flex-wrap items-end gap-3 rounded-xl border border-white/10 bg-black/30 p-3">
        <label className="grid gap-1 text-xs text-white/50">
          State
          <select
            value={state}
            onChange={(e) => {
              setState(e.target.value);
              setPulled(false);
            }}
            className="min-w-[5.5rem] rounded-lg border border-white/15 bg-[#050507] px-3 py-2 font-mono text-sm text-white"
          >
            <option value="">Select…</option>
            {US_STATE_OPTIONS.map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-xs text-white/50">
          Niche
          <select
            value={niche}
            onChange={(e) => {
              setNiche(e.target.value as DatasetBrowserNicheId | "");
              setPulled(false);
            }}
            className="min-w-[10rem] rounded-lg border border-white/15 bg-[#050507] px-3 py-2 font-mono text-sm text-white"
          >
            <option value="">Select…</option>
            {DATASET_BROWSER_NICHES.map((row) => (
              <option key={row.id} value={row.id}>
                {row.label}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          disabled={!canPull || busy}
          onClick={() => void pull()}
          className="rounded-full bg-[#00ffcc] px-5 py-2.5 text-sm font-semibold text-[#050507] disabled:opacity-40"
        >
          {busy ? "Pulling…" : `Pull ${DATASET_PULL_LIMIT}`}
        </button>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {DATASET_IMAGE_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => {
              setImageTab(tab.id);
              setPulled(false);
              setRows([]);
            }}
            className={`rounded-lg border px-3 py-2 text-left ${
              imageTab === tab.id
                ? "border-[#00f2fe]/50 bg-[#00f2fe]/10"
                : "border-white/10 bg-black/20"
            }`}
          >
            <span
              className={`block font-mono text-[10px] uppercase tracking-wider ${
                imageTab === tab.id ? "text-[#00f2fe]" : "text-white/55"
              }`}
            >
              {tab.label}
            </span>
          </button>
        ))}
      </div>
      {tabMeta ? <p className="mt-2 text-xs text-white/45">{tabMeta.hint}</p> : null}

      {note ? <p className="mt-3 font-mono text-[11px] text-white/55">{note}</p> : null}

      {!pulled ? (
        <p className="mt-6 text-sm text-white/40">Select state + niche, then Pull {DATASET_PULL_LIMIT}.</p>
      ) : rows.length === 0 ? (
        <p className="mt-6 text-sm text-white/40">No leads in this tab for {state} · {niche}.</p>
      ) : (
        <ul className="mt-4 space-y-2">
          {rows.map((row) => {
            const track = heroQueueTrack(row.heroStatus);
            const hasImage = imageTab === "has_image";
            return (
              <li
                key={row.id}
                className="flex flex-wrap items-center gap-3 rounded-xl border border-white/10 bg-black/25 px-3 py-2"
              >
                {thumb(row) ? (
                  <img src={thumb(row)} alt="" className="h-12 w-16 shrink-0 rounded object-cover" />
                ) : (
                  <div className="flex h-12 w-16 shrink-0 items-center justify-center rounded border border-dashed border-white/15 font-mono text-[8px] text-white/35">
                    Default
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-white/90">{row.businessName}</p>
                  <p className="font-mono text-[10px] text-white/45">
                    {[row.city, row.state].filter(Boolean).join(" · ")} · {row.contactPhone}
                  </p>
                </div>
                <Badge tone={hasImage ? "warn" : "ok"}>{hasImage ? "Has photo" : "Default hero"}</Badge>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="font-mono text-[10px] text-[#00f2fe]"
                    onClick={() => setDrawerId(row.id)}
                  >
                    {hasImage ? "Edit & upgrade" : "Preview default"}
                  </button>
                  <a
                    href={row.previewUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="font-mono text-[10px] text-white/50"
                  >
                    Storefront
                  </a>
                  {hasImage ? (
                    <label className="cursor-pointer font-mono text-[10px] text-amber-200">
                      Upload hero
                      <input
                        type="file"
                        accept="image/*,video/mp4,video/webm"
                        className="hidden"
                        disabled={busy}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) void uploadHero(row.id, file);
                          e.target.value = "";
                        }}
                      />
                    </label>
                  ) : null}
                </div>
                <span className="sr-only">{heroQueueTrackLabel(track)}</span>
              </li>
            );
          })}
        </ul>
      )}

      {drawer ? (
        <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/70 p-4 sm:items-center">
          <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-white/15 bg-[#0a0c10] p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold text-white">{drawer.businessName}</h3>
                <p className="font-mono text-[11px] text-white/45">{drawer.leadSlug}</p>
              </div>
              <button type="button" className="font-mono text-xs text-white/50" onClick={() => setDrawerId(null)}>
                Close
              </button>
            </div>
            <p className="mt-3 text-sm text-white/65">
              {imageTab === "has_image"
                ? "Replace or upgrade the scraped photo with an Axiom-bound hero (still or loop)."
                : "This lead ships the niche default poster + loop; name and phone are inlaid on the storefront hero."}
            </p>
            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              <div>
                <p className="font-mono text-[10px] uppercase text-white/40">Source</p>
                {thumb(drawer) ? (
                  <img src={thumb(drawer)} alt="" className="mt-2 w-full rounded-lg object-cover" />
                ) : (
                  <p className="mt-2 text-sm text-white/50">No photo — default niche media only.</p>
                )}
                {imageTab === "has_image" ? (
                  <label className="mt-4 inline-flex cursor-pointer items-center gap-2 rounded-lg border border-[#00ffcc]/40 px-3 py-2 font-mono text-[10px] uppercase text-[#00ffcc]">
                    Upload Axiom hero
                    <input
                      type="file"
                      accept="image/*,video/mp4,video/webm"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) void uploadHero(drawer.id, file);
                        e.target.value = "";
                      }}
                    />
                  </label>
                ) : null}
              </div>
              <div>
                <p className="font-mono text-[10px] uppercase text-white/40">Hero preview</p>
                {nicheDefaultHeroConfig(drawer.tradeType, drawer.tradeLabel).plumbingNightDemo ? (
                  <iframe
                    title="Hero preview"
                    src={previewFrame(drawer)}
                    className="mt-2 aspect-video w-full rounded-lg border border-white/10 bg-black"
                  />
                ) : (
                  <video
                    className="mt-2 aspect-video w-full rounded-lg border border-white/10 bg-black object-cover"
                    src={previewFrame(drawer)}
                    poster={nicheDefaultHeroConfig(drawer.tradeType, drawer.tradeLabel).posterUrl}
                    autoPlay
                    muted
                    loop
                    playsInline
                  />
                )}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}

export default DatasetBrowser;