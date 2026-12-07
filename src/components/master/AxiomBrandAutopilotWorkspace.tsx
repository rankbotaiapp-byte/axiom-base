"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { masterDeskFetch } from "@/lib/axiom/master-desk-client";
import { useAutopilotSwitches } from "@/hooks/use-autopilot-switches";

const NICHE_KEYS = [
  "plumbing",
  "electrical",
  "hvac",
  "auto_repair",
  "fishing_guide",
  "hunting_guide",
  "barber",
  "tattoo",
] as const;

type BrandChannel = {
  target: string;
  label: string;
  connected: boolean;
  ownerGranted: boolean;
  autopilotEnabled: boolean;
  status: string;
  expiresAt: string | null;
  gateReason: string | null;
};

type SheetRow = {
  id: string;
  niche: string;
  title: string;
  tileCount: number;
  tiles: Array<{ id: string; stillUrl: string; category: string; row: number; col: number }>;
};

type Desk = {
  brand: {
    ledgerSlug: string | null;
    shopName: string | null;
    origin: string;
    funnelHome: string;
    channels: BrandChannel[];
  };
  sheets: SheetRow[];
  pending: Array<{
    id: string;
    shopSlug: string;
    caption: string;
    tileId: string;
    sheetId: string;
    stillUrl: string;
    funnelUrl: string;
    approvalToken: string;
  }>;
};

export function AxiomBrandAutopilotWorkspace({ attached }: { attached: boolean }) {
  const { switches } = useAutopilotSwitches();
  const brandOn = switches.axiom_brand_autopilot;
  const cropOn = switches.collage_auto_crop;
  const [desk, setDesk] = useState<Desk | null>(null);
  const [ledgerSlug, setLedgerSlug] = useState("");
  const [funnelMode, setFunnelMode] = useState<"homeowner_booking" | "b2b_contractor">("b2b_contractor");
  const [nicheFilter, setNicheFilter] = useState<string>("plumbing");
  const [selectedSheet, setSelectedSheet] = useState("");
  const [selectedTile, setSelectedTile] = useState("");
  const [channelDraft, setChannelDraft] = useState<Record<string, { ownerGranted: boolean; autopilotEnabled: boolean }>>({});
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  const load = useCallback(async () => {
    if (!attached) return;
    const q = ledgerSlug ? `?ledgerSlug=${encodeURIComponent(ledgerSlug)}` : "";
    const res = await masterDeskFetch(`/api/master/axiom-brand${q}`);
    if (!res.ok) return;
    const body = (await res.json()) as Desk;
    setDesk(body);
    if (body.brand.ledgerSlug && !ledgerSlug) setLedgerSlug(body.brand.ledgerSlug);
    const draft: Record<string, { ownerGranted: boolean; autopilotEnabled: boolean }> = {};
    for (const ch of body.brand.channels) {
      draft[ch.target] = { ownerGranted: ch.ownerGranted, autopilotEnabled: ch.autopilotEnabled };
    }
    setChannelDraft(draft);
  }, [attached, ledgerSlug]);

  useEffect(() => {
    void load();
  }, [load]);

  const sheetsForNiche = useMemo(() => {
    if (!desk) return [];
    return desk.sheets.filter((row) => row.niche === nicheFilter || row.id.startsWith(nicheFilter));
  }, [desk, nicheFilter]);

  const sheet = useMemo(
    () => sheetsForNiche.find((row) => row.id === selectedSheet) ?? sheetsForNiche[0],
    [sheetsForNiche, selectedSheet],
  );

  useEffect(() => {
    if (sheetsForNiche[0] && !selectedSheet) setSelectedSheet(sheetsForNiche[0].id);
  }, [sheetsForNiche, selectedSheet]);

  const enabledChannels = useMemo(
    () =>
      Object.entries(channelDraft)
        .filter(([, v]) => v.autopilotEnabled && v.ownerGranted)
        .map(([k]) => k),
    [channelDraft],
  );

  async function saveChannels() {
    if (!ledgerSlug) return;
    setBusy(true);
    setNote("");
    try {
      const res = await masterDeskFetch("/api/master/axiom-brand", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "channels",
          ledgerSlug,
          toggles: channelDraft,
        }),
      });
      const body = (await res.json()) as { ok?: boolean; error?: string };
      setNote(body.ok ? "Channel permissions saved." : body.error || "Save failed.");
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function stage() {
    if (!ledgerSlug) {
      setNote("Set ledger shop slug (AXIOM_PLATFORM_SHOP_SLUG or field below).");
      return;
    }
    setBusy(true);
    setNote("");
    try {
      const res = await masterDeskFetch("/api/master/axiom-brand", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "stage",
          ledgerSlug,
          niche: nicheFilter,
          sheetId: selectedSheet || undefined,
          tileId: selectedTile || undefined,
          slotCount: selectedTile ? 1 : 5,
          funnelMode,
          channelTargets: enabledChannels.length ? enabledChannels : undefined,
        }),
      });
      const body = (await res.json()) as { ok?: boolean; error?: string; staged?: number };
      setNote(body.ok ? `Staged ${body.staged ?? 0} brand posts.` : body.error || "Stage failed.");
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function approve(token: string, slug: string) {
    setBusy(true);
    try {
      const res = await masterDeskFetch("/api/master/axiom-brand", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "approve", approvalToken: token, approveSlug: slug }),
      });
      const body = (await res.json()) as { approved?: number };
      setNote(`Approved ${body.approved ?? 0} posts.`);
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function skip(token: string, slug: string) {
    setBusy(true);
    try {
      const res = await masterDeskFetch("/api/master/axiom-brand", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "skip", approvalToken: token, approveSlug: slug }),
      });
      const body = (await res.json()) as { skipped?: number };
      setNote(`Skipped ${body.skipped ?? 0} posts.`);
      await load();
    } finally {
      setBusy(false);
    }
  }

  if (!attached) {
    return <p className="text-sm text-white/55">Unlock the desk for Axiom Brand Autopilot.</p>;
  }
  if (!desk) {
    return <p className="text-sm text-white/55">Loading Axiom brand workspace…</p>;
  }

  return (
    <div
      className={`space-y-6 rounded-2xl border bg-[#030712]/80 p-5 ${
        brandOn && cropOn ? "border-[#00f2fe]/25" : "border-white/10 opacity-80"
      }`}
    >
      {!brandOn || !cropOn ? (
        <p className="rounded-lg border border-amber-500/35 bg-amber-950/30 px-3 py-2 text-xs text-amber-100/90">
          Turn on{" "}
          {!brandOn ? "Axiom brand Autopilot" : ""}
          {!brandOn && !cropOn ? " and " : ""}
          {!cropOn ? "Collage tile picker" : ""} in Command → Autopilot switches to stage posts.
        </p>
      ) : null}
      <div>
        <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#00f2fe]">Axiom Brand Autopilot</p>
        <h2 className="mt-1 text-lg font-semibold text-white">rankbotapp.com</h2>
        <p className="mt-2 text-sm text-white/60">
          First-party web presence + social. Posts tag{" "}
          <span className="font-mono text-[#00ffcc]">tile_id</span> with{" "}
          <span className="font-mono text-white/80">utm_source=autopilot</span> and{" "}
          <span className="font-mono text-white/80">utm_campaign=axiom_brand</span>.
        </p>
      </div>

      <label className="block text-xs text-white/50">
        Ledger shop slug (DB owner for posts)
        <input
          value={ledgerSlug}
          onChange={(e) => setLedgerSlug(e.target.value)}
          placeholder="axiom-platform or set AXIOM_PLATFORM_SHOP_SLUG"
          className="mt-1 w-full rounded-lg border border-white/15 bg-black/40 px-3 py-2 font-mono text-sm text-white"
        />
      </label>

      <div className="grid gap-2 sm:grid-cols-2">
        {desk.brand.channels.map((ch) => (
          <HudDiv
            key={ch.target}
            className="rounded-xl border border-white/10 bg-black/30 p-3 text-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-white/85">{ch.label}</span>
              <span
                className={`font-mono text-[9px] uppercase ${
                  ch.connected ? "text-emerald-400" : "text-white/40"
                }`}
              >
                {ch.status}
              </span>
            </div>
            <label className="mt-2 flex items-center gap-2 text-white/60">
              <input
                type="checkbox"
                checked={channelDraft[ch.target]?.ownerGranted ?? false}
                onChange={(e) =>
                  setChannelDraft((prev) => ({
                    ...prev,
                    [ch.target]: {
                      ownerGranted: e.target.checked,
                      autopilotEnabled: prev[ch.target]?.autopilotEnabled ?? false,
                    },
                  }))
                }
              />
              Owner granted
            </label>
            <label className="mt-1 flex items-center gap-2 text-white/60">
              <input
                type="checkbox"
                checked={channelDraft[ch.target]?.autopilotEnabled ?? false}
                onChange={(e) =>
                  setChannelDraft((prev) => ({
                    ...prev,
                    [ch.target]: {
                      ownerGranted: prev[ch.target]?.ownerGranted ?? false,
                      autopilotEnabled: e.target.checked,
                    },
                  }))
                }
              />
              Autopilot enabled
            </label>
            {ch.gateReason ? (
              <p className="mt-1 font-mono text-[9px] text-amber-400/90">gate: {ch.gateReason}</p>
            ) : null}
          </HudDiv>
        ))}
      </div>
      <button
        type="button"
        disabled={busy || !ledgerSlug}
        onClick={() => void saveChannels()}
        className="rounded-lg border border-[#00f2fe]/45 px-4 py-2 font-mono text-[10px] uppercase text-[#00f2fe] disabled:opacity-40"
      >
        Save channel permissions
      </button>

      <div className="flex flex-wrap gap-2">
        <label className="text-xs text-white/50">
          Funnel caption
          <select
            value={funnelMode}
            onChange={(e) => setFunnelMode(e.target.value as typeof funnelMode)}
            className="ml-2 rounded-lg border border-white/15 bg-black/40 px-2 py-1 text-sm text-white"
          >
            <option value="b2b_contractor">B2B contractor / shop owner</option>
            <option value="homeowner_booking">Homeowner booking</option>
          </select>
        </label>
      </div>

      <HudDiv className="flex flex-wrap gap-2">
        {NICHE_KEYS.map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => {
              setNicheFilter(key);
              setSelectedSheet("");
              setSelectedTile("");
            }}
            className={`rounded-lg border px-2 py-1 font-mono text-[10px] uppercase ${
              nicheFilter === key ? "border-[#00ffcc]/60 text-[#00ffcc]" : "border-white/15 text-white/45"
            }`}
          >
            {key.replace(/_/g, " ")}
          </button>
        ))}
      </HudDiv>

      <div className="flex flex-wrap gap-1">
        {sheetsForNiche.map((row) => (
          <button
            key={row.id}
            type="button"
            onClick={() => {
              setSelectedSheet(row.id);
              setSelectedTile("");
            }}
            className={`rounded border px-2 py-0.5 font-mono text-[9px] ${
              selectedSheet === row.id ? "border-[#00f2fe] text-[#00f2fe]" : "border-white/10 text-white/40"
            }`}
          >
            {row.id}
          </button>
        ))}
      </div>

      {sheet && cropOn ? (
        <HudDiv className="grid grid-cols-4 gap-2">
          {sheet.tiles.map((tile) => (
            <button
              key={tile.id}
              type="button"
              onClick={() => setSelectedTile(tile.id)}
              className={`relative aspect-square overflow-hidden rounded-lg border ${
                selectedTile === tile.id ? "border-[#00f2fe] ring-1 ring-[#00f2fe]/50" : "border-white/10"
              }`}
            >
              <img src={tile.stillUrl} alt="" className="h-full w-full object-cover" loading="lazy" />
            </button>
          ))}
        </HudDiv>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={busy || !brandOn || !cropOn}
          onClick={() => void stage()}
          className="rounded-full bg-[#00ffcc] px-5 py-2 text-sm font-semibold text-[#050507] disabled:opacity-40"
        >
          Stage for 1-tap approval
        </button>
        {note ? <p className="text-sm text-white/55">{note}</p> : null}
      </div>

      {desk.pending.length ? (
        <ul className="space-y-3">
          {desk.pending.map((post) => (
            <li key={post.id} className="rounded-xl border border-white/10 p-3 text-sm">
              <p className="line-clamp-2 text-white/75">{post.caption}</p>
              <p className="mt-1 font-mono text-[10px] text-white/40">
                {post.sheetId} · {post.tileId}
              </p>
              <HudDiv className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void approve(post.approvalToken, post.shopSlug)}
                  className="rounded-lg border border-[#00f2fe]/50 px-3 py-1 font-mono text-[10px] uppercase text-[#00f2fe]"
                >
                  Approve
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void skip(post.approvalToken, post.shopSlug)}
                  className="rounded-lg border border-white/20 px-3 py-1 font-mono text-[10px] uppercase text-white/55"
                >
                  Skip
                </button>
                <a
                  href={post.funnelUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-lg border border-white/15 px-3 py-1 font-mono text-[10px] uppercase text-white/50"
                >
                  Funnel preview
                </a>
              </HudDiv>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-white/40">No Axiom brand posts awaiting approval.</p>
      )}
    </div>
  );
}

function HudDiv(props: React.ComponentProps<"div">) {
  return <div {...props} />;
}