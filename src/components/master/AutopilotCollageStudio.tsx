"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { masterDeskFetch } from "@/lib/axiom/master-desk-client";
import { useAutopilotSwitches } from "@/hooks/use-autopilot-switches";

type Desk = {
  origin: string;
  sheets: Array<{
    id: string;
    niche: string;
    title: string;
    tileCount: number;
    tiles: Array<{
      id: string;
      stillUrl: string;
      category: string;
      row: number;
      col: number;
    }>;
  }>;
  tenants: Array<{ slug: string; name: string; niche: string }>;
  pending: Array<{
    id: string;
    shopSlug?: string;
    caption: string;
    tileId: string;
    sheetId: string;
    stillUrl: string;
    status: string;
    funnelUrl: string;
    approvalToken: string;
  }>;
  webPresence: { label: string; funnelHome: string };
};

export function AutopilotCollageStudio({ attached }: { attached: boolean }) {
  const { switches } = useAutopilotSwitches();
  const cropOn = switches.collage_auto_crop;
  const [desk, setDesk] = useState<Desk | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [targetKind, setTargetKind] = useState<"web_presence" | "tenant">("tenant");
  const [tenantSlug, setTenantSlug] = useState("");
  const [ledgerSlug, setLedgerSlug] = useState("");
  const [selectedSheet, setSelectedSheet] = useState("");
  const [selectedTile, setSelectedTile] = useState("");

  const load = useCallback(async () => {
    if (!attached) return;
    setError("");
    const res = await masterDeskFetch("/api/master/collage-studio");
    if (!res.ok) {
      setError("Could not load collage studio.");
      return;
    }
    setDesk((await res.json()) as Desk);
  }, [attached]);

  useEffect(() => {
    void load();
  }, [load]);

  const sheet = useMemo(
    () => desk?.sheets.find((row) => row.id === selectedSheet) ?? desk?.sheets[0],
    [desk, selectedSheet],
  );

  useEffect(() => {
    if (desk?.sheets[0] && !selectedSheet) setSelectedSheet(desk.sheets[0].id);
    if (desk?.tenants[0] && !tenantSlug) setTenantSlug(desk.tenants[0].slug);
  }, [desk, selectedSheet, tenantSlug]);

  async function assign() {
    setBusy(true);
    setNote("");
    try {
      const res = await masterDeskFetch("/api/master/collage-studio", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "assign",
          targetKind,
          tenantSlug: targetKind === "tenant" ? tenantSlug : undefined,
          ledgerSlug: targetKind === "web_presence" ? ledgerSlug || tenantSlug : undefined,
          sheetId: selectedSheet || undefined,
          tileId: selectedTile || undefined,
          slotCount: 5,
        }),
      });
      const body = (await res.json()) as { ok?: boolean; error?: string; staged?: number };
      if (!res.ok || !body.ok) {
        setNote(body.error || "Staging failed.");
        return;
      }
      setNote(`Staged ${body.staged ?? 0} posts (pending approval).`);
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function approvePack(token: string, slug: string) {
    setBusy(true);
    setNote("");
    try {
      const res = await masterDeskFetch("/api/master/collage-studio", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "approve",
          approvalToken: token,
          approveSlug: slug,
        }),
      });
      const body = (await res.json()) as { ok?: boolean; approved?: number };
      if (!res.ok || !body.ok) {
        setNote("Approve failed.");
        return;
      }
      setNote(`Approved ${body.approved ?? 0} posts.`);
      await load();
    } finally {
      setBusy(false);
    }
  }

  if (!attached) {
    return <p className="text-sm text-white/55">Unlock the studio to manage collage Autopilot.</p>;
  }
  if (!desk) {
    return <p className="text-sm text-white/55">{error || "Loading collage library…"}</p>;
  }

  return (
    <div className="space-y-6">
      {!cropOn ? (
        <p className="rounded-lg border border-white/15 bg-black/40 px-3 py-2 text-xs text-white/55">
          Collage tile picker is off — enable it in Command → Autopilot switches.
        </p>
      ) : null}
      <p className="text-sm text-white/70">
        Full 4×4 sheet library across eight niches. Funnel posts are date / season / weather aware; crop stills carry{" "}
        <span className="font-mono text-[#00f2fe]">tile_id</span> + UTM attribution. One tap approves pending packs.
      </p>

      <HudDiv className="grid gap-3 md:grid-cols-3">
        <label className="text-xs text-white/50">
          Autopilot target
          <select
            value={targetKind}
            onChange={(e) => setTargetKind(e.target.value as "web_presence" | "tenant")}
            className="mt-1 w-full rounded-lg border border-white/15 bg-black/40 px-3 py-2 text-sm text-white"
          >
            <option value="tenant">Tenant storefront</option>
            <option value="web_presence">Axiom web — rankbotapp.com</option>
          </select>
        </label>
        <label className="text-xs text-white/50">
          {targetKind === "tenant" ? "Tenant slug" : "Ledger shop (DB)"}
          <select
            value={tenantSlug}
            onChange={(e) => setTenantSlug(e.target.value)}
            className="mt-1 w-full rounded-lg border border-white/15 bg-black/40 px-3 py-2 text-sm text-white"
          >
            {desk.tenants.map((row) => (
              <option key={row.slug} value={row.slug}>
                {row.name} · {row.slug}
              </option>
            ))}
          </select>
        </label>
        {targetKind === "web_presence" ? (
          <label className="text-xs text-white/50">
            Funnel home
            <input
              readOnly
              value={desk.webPresence.funnelHome}
              className="mt-1 w-full rounded-lg border border-[#00f2fe]/30 bg-black/40 px-3 py-2 text-xs font-mono text-[#00f2fe]"
            />
          </label>
        ) : null}
      </HudDiv>

      <div className="flex flex-wrap gap-2">
        {desk.sheets.map((row) => (
          <button
            key={row.id}
            type="button"
            onClick={() => {
              setSelectedSheet(row.id);
              setSelectedTile("");
            }}
            className={`rounded-lg border px-2 py-1 font-mono text-[10px] uppercase tracking-[0.12em] ${
              selectedSheet === row.id
                ? "border-[#00ffcc]/60 text-[#00ffcc]"
                : "border-white/15 text-white/50"
            }`}
          >
            {row.id}
          </button>
        ))}
      </div>

      {sheet && cropOn ? (
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-white/45">
            {sheet.title} · {sheet.tileCount} tiles
          </p>
          <div className="mt-3 grid grid-cols-4 gap-2">
            {sheet.tiles.map((tile) => (
              <button
                key={tile.id}
                type="button"
                onClick={() => setSelectedTile(tile.id)}
                className={`relative aspect-square overflow-hidden rounded-lg border ${
                  selectedTile === tile.id ? "border-[#00f2fe] ring-1 ring-[#00f2fe]/60" : "border-white/10"
                }`}
              >
                <img src={tile.stillUrl} alt="" className="h-full w-full object-cover" loading="lazy" />
                <span className="absolute bottom-0 left-0 right-0 bg-black/65 px-1 py-0.5 font-mono text-[8px] text-white/70">
                  {tile.category}
                </span>
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy || !cropOn}
          onClick={() => void assign()}
          className="rounded-full bg-[#00ffcc] px-5 py-2 text-sm font-semibold text-[#050507] disabled:opacity-40"
        >
          Stage weekly funnel pack
        </button>
        {note ? <p className="text-sm text-white/60">{note}</p> : null}
      </div>

      {desk.pending.length ? (
        <div className="rounded-2xl border border-white/10 bg-black/30 p-4">
          <h3 className="text-sm font-semibold">Pending approval</h3>
          <ul className="mt-3 space-y-3">
            {desk.pending.map((post) => (
              <li key={post.id} className="rounded-xl border border-white/10 p-3 text-sm">
                <p className="line-clamp-2 text-white/75">{post.caption}</p>
                <p className="mt-1 font-mono text-[10px] text-white/40">
                  {post.sheetId || "sheet"} · {post.tileId || "tile"}
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void approvePack(post.approvalToken, post.shopSlug || tenantSlug)}
                    className="rounded-lg border border-[#00f2fe]/50 px-3 py-1 font-mono text-[10px] uppercase text-[#00f2fe]"
                  >
                    Approve pack (1-tap)
                  </button>
                  <a
                    href={post.funnelUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-lg border border-white/15 px-3 py-1 font-mono text-[10px] uppercase text-white/55"
                  >
                    Preview funnel
                  </a>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="text-sm text-white/45">No collage posts awaiting approval.</p>
      )}
    </div>
  );
}

function HudDiv(props: React.ComponentProps<"div">) {
  return <div {...props} />;
}