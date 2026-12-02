"use client";

import { useState } from "react";
import type { ApprovalPack, ApprovalPost } from "@/lib/axiom/demand-radar";

type WeeklyApprovalDeskProps = {
  pack: ApprovalPack;
};

export function WeeklyApprovalDesk({ pack }: WeeklyApprovalDeskProps) {
  const [rows, setRows] = useState<ApprovalPost[]>(pack.posts);
  const [drafts, setDrafts] = useState<Record<string, string>>(() =>
    Object.fromEntries(pack.posts.map((row) => [row.id, row.caption])),
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState("");

  async function run(action: "approve_all" | "approve" | "swap" | "caption", postId?: string) {
    setBusy(action + (postId || ""));
    setNote("");
    try {
      const response = await fetch("/api/storefront/approve", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          slug: pack.slug,
          token: pack.token,
          action,
          postId,
          caption: postId ? drafts[postId] : undefined,
        }),
      });
      const json = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        pack?: ApprovalPack;
      };
      if (json.pack) setRows(json.pack.posts);
      if (action === "approve_all" && response.ok) setRows([]);
      if (!json.pack && json.ok && action === "approve") {
        setRows((current) => current.filter((row) => row.id !== postId));
      }
      setNote(json.error || (response.ok ? "Saved." : "Could not save."));
    } catch {
      setNote("Check the connection and try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <main className="min-h-dvh bg-[#050507] px-4 py-6 text-[#f4f7fb]">
      <div className="mx-auto grid w-full max-w-lg gap-4">
        <header className="rounded-2xl border border-white/12 bg-[#0B0D12] p-5 shadow-[0_0_40px_rgba(0,255,204,0.08)]">
          <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#00ffcc]">Weekly radar</p>
          <h1 className="mt-1 text-2xl font-semibold">{pack.shopName}</h1>
          <p className="mt-2 text-sm text-white/65">
            {rows.length} posts staged pending approval. Silence never auto-posts.
          </p>
          <button
            type="button"
            disabled={busy !== null || rows.length === 0}
            data-testid="approve-all"
            onClick={() => void run("approve_all")}
            className="mt-4 inline-flex min-h-12 w-full items-center justify-center rounded-full bg-[#FFE500] px-4 text-sm font-semibold text-[#050507]"
          >
            {busy === "approve_all" ? "Approving…" : "Approve All"}
          </button>
        </header>
        {note ? <p className="text-sm text-[#00ffcc]">{note}</p> : null}
        {rows.length === 0 ? (
          <p className="rounded-2xl border border-white/10 p-5 text-sm text-white/70">Queue is clear. Nice work.</p>
        ) : null}
        {rows.map((row) => (
          <article key={row.id} className="grid gap-3 rounded-2xl border border-white/12 bg-[#0B0D12] p-4">
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#FFE500]">
              {row.funnel ? row.funnel.replace(/_/g, " ") : row.seasonalTheme}
            </p>
            <p className="text-xs text-white/45">{row.scheduledFor ? row.scheduledFor.slice(0, 10) : "unscheduled"}</p>
            {row.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={row.imageUrl} alt="" loading="lazy" className="aspect-square w-32 rounded-lg border border-white/10 object-cover" />
            ) : null}
            {row.ctaLabel ? (
              <p className="text-xs text-white/60">
                Button: <span className="text-[#00ffcc]">{row.ctaLabel}</span>
              </p>
            ) : null}
            <label className="grid gap-1 text-xs text-white/55">
              Caption
              <textarea
                value={drafts[row.id] ?? row.caption}
                onChange={(event) => setDrafts((cur) => ({ ...cur, [row.id]: event.target.value }))}
                className="min-h-24 rounded-xl border border-white/15 bg-[#050507] px-3 py-2 text-sm text-[#f4f7fb] outline-none focus:border-[#00ffcc]"
              />
            </label>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void run("approve", row.id)}
                className="min-h-11 rounded-full bg-[#00ffcc] text-xs font-semibold text-[#050507]"
              >
                Approve
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void run("swap", row.id)}
                className="min-h-11 rounded-full border border-[#FFE500]/70 text-xs font-semibold text-[#FFE500]"
              >
                Swap
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void run("caption", row.id)}
                className="min-h-11 rounded-full border border-white/20 text-xs font-semibold text-white"
              >
                Save caption
              </button>
            </div>
          </article>
        ))}
      </div>
    </main>
  );
}
