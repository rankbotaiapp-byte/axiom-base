"use client";

import { useCallback, useEffect, useState, type ClipboardEvent, type DragEvent, type ReactNode } from "react";
import { masterDeskFetch } from "@/lib/axiom/master-desk-client";
import { LiveOutreachOptimizer } from "@/components/master/LiveOutreachOptimizer";

/**
 * Daily Outreach & Hero Upgrade Cockpit. Four plain-English steps:
 * 1 Load batch → 2 Photo + Axiom Upgrade Hero → 3 Preview & Approve → 4 Safe send (existing 3-button bar).
 * Nothing on this card sends: only LIVE TO FIRE in Step 4 does, and only for approved leads.
 */

type Stats = {
  live: boolean;
  sentToday: number;
  dailyCap: number;
  emailsSent7d: number;
  previewsOpened7d: number;
  trialsStarted7d: number;
  batchToday: number;
  heroesReady: number;
  approvedWaiting: number;
  queuedPending: number;
};

type Lead = {
  slug: string;
  businessName: string;
  trade: string;
  city: string;
  state: string;
  email: string;
  website: string;
  sourceUrl: string;
  sourceKind: string;
  heroUrl: string;
  heroStatus: string;
  heroDetail: string;
  displayHeroUrl: string;
  approved: boolean;
  emailedAt: string | null;
  batchDate: string | null;
};

type Snapshot = {
  stats: Stats;
  headline: string;
  nextAction: string;
  leads: Lead[];
  filters: { trades: { value: string; count: number }[]; states: { value: string; count: number }[] };
};

type EmailPreview = {
  subject: string;
  html: string;
  ctaUrl: string;
  to: string;
  from: string;
  replyTo: string;
};

const SIZES = [10, 15, 20] as const;

async function call<T>(init: { method?: "GET" | "POST"; body?: Record<string, unknown> }, timeoutMs?: number): Promise<T> {
  const res = await masterDeskFetch(
    "/api/master/cockpit",
    {
      method: init.method ?? "POST",
      headers: { "content-type": "application/json" },
      body: init.body ? JSON.stringify(init.body) : undefined,
    },
    timeoutMs ? { ms: timeoutMs, reason: "The Axiom Upgrade took too long. Try again." } : undefined,
  );
  const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string } & T;
  if (!res.ok || json.ok === false) throw new Error(json.error || `Request failed (${res.status})`);
  return json;
}

/** Screenshots can be huge: shrink to ≤1600px JPEG so the upload stays well under request limits. */
async function fileToDataUrl(file: File): Promise<string> {
  const raw = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Could not read that image."));
    reader.readAsDataURL(file);
  });
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("That file is not an image."));
    el.src = raw;
  });
  const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.naturalWidth * scale);
  canvas.height = Math.round(img.naturalHeight * scale);
  canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.88);
}

function imageFrom(items: DataTransferItemList | FileList | null | undefined): File | null {
  if (!items) return null;
  for (const item of Array.from(items as ArrayLike<DataTransferItem | File>)) {
    const file = "getAsFile" in item ? (item.kind === "file" ? item.getAsFile() : null) : item;
    if (file && file.type.startsWith("image/")) return file;
  }
  return null;
}

export function DailyCockpit({ attached }: { attached: boolean }) {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [error, setError] = useState("");
  const [trade, setTrade] = useState("");
  const [state, setState] = useState("");
  const [city, setCity] = useState("");
  const [size, setSize] = useState<(typeof SIZES)[number]>(10);
  const [loadBusy, setLoadBusy] = useState(false);
  const [preview, setPreview] = useState<{ lead: Lead; email: EmailPreview } | null>(null);

  const refresh = useCallback(async () => {
    try {
      const next = await call<Snapshot>({ method: "GET" });
      setSnap(next);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the cockpit.");
    }
  }, []);

  useEffect(() => {
    if (!attached) return;
    void refresh();
    const timer = window.setInterval(() => void refresh(), 30_000);
    return () => window.clearInterval(timer);
  }, [attached, refresh]);

  const replaceLead = (lead: Lead) =>
    setSnap((s) => (s ? { ...s, leads: s.leads.map((l) => (l.slug === lead.slug ? lead : l)) } : s));

  async function loadBatch() {
    setLoadBusy(true);
    setError("");
    try {
      const res = await call<{ added: number }>({ body: { action: "load", trade, state, city, size } });
      if (res.added === 0) setError("No new leads matched those filters (valid email, not unsubscribed, not yet emailed).");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the batch.");
    } finally {
      setLoadBusy(false);
    }
  }

  async function openPreview(lead: Lead) {
    try {
      const res = await call<{ email: EmailPreview }>({ body: { action: "preview", slug: lead.slug } });
      setPreview({ lead, email: res.email });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Preview failed.");
    }
  }

  async function toggleApprove(lead: Lead, approved: boolean) {
    try {
      const res = await call<{ lead: Lead }>({ body: { action: "approve", slug: lead.slug, approved } });
      replaceLead(res.lead);
      setPreview((p) => (p && p.lead.slug === lead.slug ? { ...p, lead: res.lead } : p));
      void refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not change approval.");
    }
  }

  const stats = snap?.stats;
  const pendingLeads = snap?.leads.filter((l) => !l.emailedAt) ?? [];
  const sentLeads = snap?.leads.filter((l) => l.emailedAt) ?? [];

  return (
    <section className="mb-6 grid gap-4" aria-label="Daily outreach cockpit">
      {/* ---------------- Executive Status Summary ---------------- */}
      <div className="rounded-2xl border border-[#FFE500]/35 bg-[#050507] p-5 shadow-[0_0_28px_rgba(255,229,0,0.08)]">
        <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#FFE500]">Executive status summary</p>
        {!attached ? (
          <p className="mt-2 text-sm text-white/55">Attach the master session to see today's numbers.</p>
        ) : (
          <>
            <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Tile label="Sent today" value={stats ? `${stats.sentToday} / ${stats.dailyCap}` : "—"} hint="Warm-up limit is 20 a day" accent="gold" />
              <Tile label="Emails sent · 7 days" value={stats ? String(stats.emailsSent7d) : "—"} hint="Real sends only" />
              <Tile label="Previews opened · 7 days" value={stats ? String(stats.previewsOpened7d) : "—"} hint="Leads who clicked their preview" />
              <Tile label="$1 trials started · 7 days" value={stats ? String(stats.trialsStarted7d) : "—"} hint="From outreach" accent="cyan" />
            </div>
            <div className="mt-4 rounded-xl border border-[#00ffcc]/30 bg-[#00ffcc]/[0.05] p-3">
              <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#00ffcc]">Next recommended action</p>
              <p className="mt-1 text-sm text-white">{snap?.nextAction ?? "Loading…"}</p>
            </div>
            {snap ? <p className="mt-2 text-xs text-white/45">{snap.headline}</p> : null}
          </>
        )}
      </div>

      {error ? (
        <p role="alert" className="rounded-xl border border-[#ff2a3d]/40 bg-[#ff2a3d]/10 px-3 py-2 text-sm text-[#ff8a95]">
          {error}
        </p>
      ) : null}

      {attached ? (
        <>
          {/* ---------------- Step 1 ---------------- */}
          <Step n={1} title="Load today's batch" done={(stats?.batchToday ?? 0) > 0}>
            <p className="text-sm text-white/60">
              Pick a trade and area. Only leads with a real email, who never unsubscribed and were never emailed, are loaded. Start small: 10 a day while
              the sending domain warms up.
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_1fr_auto]">
              <Field label="Trade">
                <select value={trade} onChange={(e) => setTrade(e.target.value)} className={inputClass}>
                  <option value="">Any trade</option>
                  {snap?.filters.trades.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.value}
                      {t.count ? ` (~${t.count.toLocaleString()})` : ""}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="State">
                <select value={state} onChange={(e) => setState(e.target.value)} className={inputClass}>
                  <option value="">Any state</option>
                  {snap?.filters.states.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.value}
                      {s.count ? ` (~${s.count.toLocaleString()})` : ""}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="City (optional)">
                <input value={city} onChange={(e) => setCity(e.target.value)} placeholder="e.g. Medford" className={inputClass} />
              </Field>
              <Field label="How many">
                <div className="flex gap-1">
                  {SIZES.map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setSize(n)}
                      className={`min-h-10 flex-1 rounded-lg border px-3 font-mono text-xs ${
                        size === n ? "border-[#FFE500] bg-[#FFE500]/15 text-[#FFE500]" : "border-white/15 text-white/60"
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </Field>
            </div>
            <button type="button" disabled={loadBusy} onClick={() => void loadBatch()} className={`${primaryClass} mt-3`}>
              {loadBusy ? "Loading…" : `Load ${size} leads`}
            </button>
          </Step>

          {/* ---------------- Steps 2 + 3 ---------------- */}
          <Step n={2} title="Photo + Axiom Upgrade Hero, then Step 3: Preview & Approve" done={(stats?.approvedWaiting ?? 0) > 0}>
            <p className="text-sm text-white/60">
              For each lead: find a photo from their website, or paste (Ctrl+V) or drop a screenshot of their truck or shop onto the card. Then press{" "}
              <b className="text-white">Axiom Upgrade Hero</b>. It keeps their real people, building and logo, and adds twilight light with cyan and
              gold edge lighting. The result goes straight onto their preview page and into the email. Then press{" "}
              <b className="text-white">Preview Email</b> and approve the ones you like.
            </p>
            {pendingLeads.length === 0 ? (
              <p className="mt-3 text-sm text-white/40">No leads waiting. Load a batch in Step 1.</p>
            ) : (
              <ul className="mt-3 grid gap-3 xl:grid-cols-2">
                {pendingLeads.map((lead) => (
                  <LeadCard
                    key={lead.slug}
                    lead={lead}
                    onChange={replaceLead}
                    onError={setError}
                    onPreview={() => void openPreview(lead)}
                    onApprove={(v) => void toggleApprove(lead, v)}
                    onRemoved={() => void refresh()}
                  />
                ))}
              </ul>
            )}
            {sentLeads.length > 0 ? (
              <p className="mt-3 text-xs text-white/45">
                Emailed today: {sentLeads.map((l) => l.businessName).join(", ")}
              </p>
            ) : null}
          </Step>

          {/* ---------------- Step 4 ---------------- */}
          <Step n={4} title="Safe send" done={(stats?.sentToday ?? 0) > 0}>
            <div className="grid gap-3 lg:grid-cols-[1fr_auto]">
              <ol className="grid gap-1 text-sm text-white/65">
                <li>
                  <b className="text-[#FFE500]">1. Flip to Live</b>: unlocks real sending. Until then everything is a simulation and nothing reaches an
                  inbox.
                </li>
                <li>
                  <b className="text-[#FFE500]">2. Load Trickle</b>: a dry run. Shows exactly how many approved leads would go out and when. Sends
                  nothing.
                </li>
                <li>
                  <b className="text-[#FFE500]">3. LIVE TO FIRE</b>: sends the approved emails, one at a time, spaced minutes apart. Only approved leads,
                  never more than {stats?.dailyCap ?? 20} a day.
                </li>
                <li className="text-[#00ffcc]">
                  Texts are blocked: these leads never opted in to SMS, so the system emails them only. Anyone who replies STOP or clicks Unsubscribe is
                  never contacted again.
                </li>
              </ol>
              <div className="rounded-xl border border-[#FFE500]/40 bg-[#FFE500]/[0.06] px-4 py-3 text-center">
                <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#FFE500]">Sent today</p>
                <p className="mt-1 text-3xl font-semibold tabular-nums text-white">
                  {stats ? `${stats.sentToday} / ${stats.dailyCap}` : "—"}
                </p>
                <p className="text-xs text-white/50">{stats ? `${stats.approvedWaiting} approved waiting` : ""}</p>
              </div>
            </div>
            <LiveOutreachOptimizer attached={attached} />
          </Step>
        </>
      ) : null}

      {preview ? (
        <PreviewModal
          preview={preview}
          onClose={() => setPreview(null)}
          onApprove={(v) => void toggleApprove(preview.lead, v)}
        />
      ) : null}
    </section>
  );
}

const inputClass =
  "min-h-10 w-full rounded-lg border border-white/15 bg-black/40 px-3 text-sm text-white outline-none focus:border-[#00ffcc]";
const primaryClass =
  "min-h-10 rounded-lg border border-[#00ffcc] bg-[#00ffcc]/10 px-4 font-mono text-[11px] uppercase tracking-[0.14em] text-[#00ffcc] disabled:opacity-40";
const ghostClass =
  "min-h-9 rounded-lg border border-white/15 px-3 font-mono text-[10px] uppercase tracking-[0.12em] text-white/70 hover:bg-white/5 disabled:opacity-40";

function Tile({ label, value, hint, accent }: { label: string; value: string; hint: string; accent?: "gold" | "cyan" }) {
  const color = accent === "gold" ? "text-[#FFE500]" : accent === "cyan" ? "text-[#00ffcc]" : "text-white";
  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
      <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-white/50">{label}</p>
      <p className={`mt-1 text-2xl font-semibold tabular-nums ${color}`}>{value}</p>
      <p className="text-[11px] text-white/40">{hint}</p>
    </div>
  );
}

function Step({ n, title, done, children }: { n: number; title: string; done: boolean; children: ReactNode }) {
  return (
    <div className="rounded-2xl border border-[#00ffcc]/25 bg-[#050507] p-5">
      <div className="flex items-center gap-3">
        <span
          className={`grid h-8 w-8 shrink-0 place-items-center rounded-full border font-mono text-sm ${
            done ? "border-[#39ff88] bg-[#39ff88]/15 text-[#39ff88]" : "border-[#00ffcc] text-[#00ffcc]"
          }`}
        >
          {done ? "✓" : n}
        </span>
        <h2 className="text-lg font-semibold text-white">
          Step {n}: {title}
        </h2>
      </div>
      <div className="mt-3">{children}</div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid gap-1">
      <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#FFE500]">{label}</span>
      {children}
    </label>
  );
}

function LeadCard({
  lead,
  onChange,
  onError,
  onPreview,
  onApprove,
  onRemoved,
}: {
  lead: Lead;
  onChange: (lead: Lead) => void;
  onError: (message: string) => void;
  onPreview: () => void;
  onApprove: (approved: boolean) => void;
  onRemoved: () => void;
}) {
  const [candidates, setCandidates] = useState<string[] | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<"" | "photos" | "source" | "upgrade" | "remove">("");
  const [dragging, setDragging] = useState(false);
  const [twist, setTwist] = useState("");

  async function findPhotos() {
    setBusy("photos");
    try {
      const res = await call<{ candidates: string[]; note: string }>({ body: { action: "photos", slug: lead.slug } });
      setCandidates(res.candidates);
      setNote(res.note);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Photo search failed.");
    } finally {
      setBusy("");
    }
  }

  async function applySource(input: { url?: string; dataUrl?: string }) {
    setBusy("source");
    try {
      const res = await call<{ lead: Lead }>({ body: { action: "source", slug: lead.slug, ...input } });
      onChange(res.lead);
      setCandidates(null);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not use that photo.");
    } finally {
      setBusy("");
    }
  }

  async function applyFile(file: File | null) {
    if (!file) return;
    try {
      await applySource({ dataUrl: await fileToDataUrl(file) });
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not read that image.");
    }
  }

  async function upgrade() {
    setBusy("upgrade");
    try {
      const res = await call<{ lead: Lead }>({ body: { action: "upgrade", slug: lead.slug, twist: twist.trim() } }, 240_000);
      onChange(res.lead);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Axiom Upgrade failed.");
    } finally {
      setBusy("");
    }
  }

  async function remove() {
    if (!window.confirm(`Drop ${lead.businessName} from today's batch?`)) return;
    setBusy("remove");
    try {
      await call({ body: { action: "remove", slug: lead.slug } });
      onRemoved();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not remove the lead.");
      setBusy("");
    }
  }

  return (
    <li
      tabIndex={0}
      onPaste={(e: ClipboardEvent<HTMLLIElement>) => {
        const file = imageFrom(e.clipboardData?.items);
        if (file) {
          e.preventDefault();
          void applyFile(file);
        }
      }}
      onDragOver={(e: DragEvent<HTMLLIElement>) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e: DragEvent<HTMLLIElement>) => {
        e.preventDefault();
        setDragging(false);
        void applyFile(imageFrom(e.dataTransfer?.files));
      }}
      className={`rounded-xl border p-4 outline-none focus:border-[#00ffcc] ${
        dragging ? "border-[#FFE500] bg-[#FFE500]/[0.06]" : lead.approved ? "border-[#39ff88]/50 bg-[#39ff88]/[0.03]" : "border-white/12 bg-white/[0.02]"
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-semibold text-white">{lead.businessName}</p>
          <p className="text-xs text-white/50">
            {[lead.trade, [lead.city, lead.state].filter(Boolean).join(", ")].filter(Boolean).join(" · ")}
          </p>
          <p className="truncate text-xs text-white/40">{lead.email}</p>
        </div>
        {lead.approved ? (
          <span className="rounded-full border border-[#39ff88] bg-[#39ff88]/15 px-3 py-1 font-mono text-[10px] uppercase tracking-[0.14em] text-[#39ff88]">
            ✓ Approved
          </span>
        ) : null}
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2">
        <Thumb label="Their photo" url={lead.sourceUrl} empty="Paste or drop a screenshot here" />
        <Thumb
          label={lead.heroStatus === "ready" ? "Axiom hero" : "Email shows (fallback)"}
          url={lead.heroStatus === "ready" ? lead.heroUrl : lead.displayHeroUrl}
          empty="No hero yet"
        />
      </div>
      {lead.heroStatus === "failed" && lead.heroDetail ? <p className="mt-2 text-xs text-[#ff8a95]">Last upgrade failed: {lead.heroDetail}</p> : null}

      {candidates ? (
        <div className="mt-3">
          {candidates.length ? (
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
              {candidates.map((url) => (
                <button
                  key={url}
                  type="button"
                  disabled={busy !== ""}
                  onClick={() => void applySource({ url })}
                  className="aspect-video overflow-hidden rounded-md border border-white/15 hover:border-[#00ffcc]"
                  title="Use this photo"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={url} alt="" className="h-full w-full object-cover" loading="lazy" />
                </button>
              ))}
            </div>
          ) : null}
          {note ? <p className="mt-2 text-xs text-white/50">{note}</p> : null}
        </div>
      ) : null}

      {/* Chat-style twist: type one line, press Enter (or tap Axiom Upgrade Hero). Owner-only, one paid call per submit. */}
      <form
        className="mt-3 flex items-center gap-2 rounded-lg border border-white/12 bg-black/30 px-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (busy === "" && lead.sourceUrl) void upgrade();
        }}
      >
        <span aria-hidden className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#FFE500]/70">
          Twist
        </span>
        <input
          value={twist}
          onChange={(e) => setTwist(e.target.value.slice(0, 160))}
          maxLength={160}
          disabled={busy !== "" || !lead.sourceUrl}
          placeholder={lead.sourceUrl ? "Optional: snowy evening, holiday lights… then Enter" : "Pick or paste a photo first"}
          aria-label={`Optional styling twist for ${lead.businessName}'s Axiom Upgrade`}
          className="min-h-9 min-w-0 flex-1 bg-transparent text-sm text-white placeholder:text-white/35 focus:outline-none"
        />
      </form>

      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" disabled={busy !== ""} onClick={() => void findPhotos()} className={ghostClass}>
          {busy === "photos" ? "Searching…" : "Find online photos"}
        </button>
        <label className={`${ghostClass} inline-flex cursor-pointer items-center`}>
          {busy === "source" ? "Uploading…" : "Upload"}
          <input type="file" accept="image/*" className="sr-only" onChange={(e) => void applyFile(e.target.files?.[0] ?? null)} />
        </label>
        <button
          type="button"
          disabled={busy !== "" || !lead.sourceUrl}
          onClick={() => void upgrade()}
          className="min-h-9 rounded-lg border border-[#FFE500] bg-[#FFE500]/10 px-3 font-mono text-[10px] uppercase tracking-[0.12em] text-[#FFE500] disabled:opacity-40"
          title={lead.sourceUrl ? "" : "Pick or paste a photo first"}
        >
          {busy === "upgrade" ? "Upgrading… (about 1 min)" : "Axiom Upgrade Hero"}
        </button>
        <button type="button" disabled={busy !== ""} onClick={onPreview} className={ghostClass}>
          Preview Email
        </button>
        <button
          type="button"
          disabled={busy !== ""}
          onClick={() => onApprove(!lead.approved)}
          className={
            lead.approved
              ? "min-h-9 rounded-lg border border-white/20 px-3 font-mono text-[10px] uppercase tracking-[0.12em] text-white/70"
              : "min-h-9 rounded-lg border border-[#39ff88] bg-[#39ff88]/10 px-3 font-mono text-[10px] uppercase tracking-[0.12em] text-[#39ff88]"
          }
        >
          {lead.approved ? "Unapprove" : "Approve"}
        </button>
        <button type="button" disabled={busy !== ""} onClick={() => void remove()} className={`${ghostClass} ml-auto`}>
          Skip
        </button>
      </div>
    </li>
  );
}

function Thumb({ label, url, empty }: { label: string; url: string; empty: string }) {
  return (
    <figure className="min-w-0">
      <div className="aspect-video overflow-hidden rounded-lg border border-white/10 bg-black/40">
        {url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={url} alt={label} className="h-full w-full object-cover" loading="lazy" />
        ) : (
          <div className="grid h-full place-items-center px-2 text-center text-[11px] text-white/35">{empty}</div>
        )}
      </div>
      <figcaption className="mt-1 font-mono text-[9px] uppercase tracking-[0.12em] text-white/45">{label}</figcaption>
    </figure>
  );
}

function PreviewModal({
  preview,
  onClose,
  onApprove,
}: {
  preview: { lead: Lead; email: EmailPreview };
  onClose: () => void;
  onApprove: (approved: boolean) => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const { lead, email } = preview;
  return (
    <div role="dialog" aria-modal="true" aria-label={`Email preview for ${lead.businessName}`} className="fixed inset-0 z-50 grid place-items-center bg-black/80 p-3">
      <div className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#00ffcc]/40 bg-[#050507]">
        <div className="grid gap-1 border-b border-white/10 p-4 text-sm">
          <p>
            <span className="text-white/45">From </span>
            <span className="text-white">{email.from}</span>
          </p>
          <p>
            <span className="text-white/45">To </span>
            <span className="text-white">{email.to}</span>
            <span className="text-white/45"> · Reply-to </span>
            <span className="text-white">{email.replyTo}</span>
          </p>
          <p>
            <span className="text-white/45">Subject </span>
            <span className="font-semibold text-white">{email.subject}</span>
          </p>
        </div>
        <iframe title="Email body" srcDoc={email.html} sandbox="" className="min-h-[55dvh] w-full flex-1 bg-[#050507]" />
        <div className="flex flex-wrap items-center gap-2 border-t border-white/10 p-3">
          <a href={email.ctaUrl} target="_blank" rel="noopener noreferrer" className={ghostClass + " inline-flex items-center"}>
            Open their preview page
          </a>
          <button
            type="button"
            onClick={() => onApprove(!lead.approved)}
            className={
              lead.approved
                ? "min-h-9 rounded-lg border border-[#39ff88] bg-[#39ff88]/15 px-3 font-mono text-[10px] uppercase tracking-[0.12em] text-[#39ff88]"
                : "min-h-9 rounded-lg border border-[#39ff88] px-3 font-mono text-[10px] uppercase tracking-[0.12em] text-[#39ff88]"
            }
          >
            {lead.approved ? "✓ Approved (click to unapprove)" : "Approve this email"}
          </button>
          <button type="button" onClick={onClose} className={`${ghostClass} ml-auto`}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
