"use client";

import { useCallback, useEffect, useState } from "react";
import { masterDeskFetch } from "@/lib/axiom/master-desk-client";

/**
 * Approval-gated B2B content drafts (auto_approve = false). Nothing posts by itself:
 * "Approve & Publish" marks a draft ready and copies it for Eric to post by hand.
 */

type Draft = {
  id: string;
  title: string;
  body: string;
  channel: string;
  status: "pending" | "published" | "rejected" | string;
  createdAt: string | null;
  decidedAt: string | null;
};

async function call(method: "GET" | "POST", body?: Record<string, unknown>): Promise<{ drafts?: Draft[]; draft?: Draft }> {
  const res = await masterDeskFetch("/api/master/content-drafts", {
    method,
    headers: { "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; drafts?: Draft[]; draft?: Draft };
  if (!res.ok || json.ok === false) throw new Error(json.error || `Request failed (${res.status})`);
  return json;
}

const CHANNEL_LABEL: Record<string, string> = { linkedin: "LinkedIn", facebook: "Facebook", email: "Email" };

export function ContentDraftQueue({ attached }: { attached: boolean }) {
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [copied, setCopied] = useState("");

  const refresh = useCallback(async () => {
    try {
      setDrafts((await call("GET")).drafts ?? []);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load drafts.");
    }
  }, []);

  useEffect(() => {
    if (attached) void refresh();
  }, [attached, refresh]);

  async function stage() {
    setBusy("stage");
    try {
      setDrafts((await call("POST", { action: "stage" })).drafts ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not stage drafts.");
    } finally {
      setBusy("");
    }
  }

  async function decide(draft: Draft, action: "publish" | "reject") {
    if (action === "publish" && !window.confirm(`Approve & Publish "${draft.title}"? It will be marked published and copied for you to post.`)) return;
    setBusy(draft.id);
    try {
      const res = await call("POST", { id: draft.id, action });
      if (res.draft) setDrafts((list) => list.map((d) => (d.id === draft.id ? res.draft! : d)));
      if (action === "publish") await copy(draft);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update the draft.");
    } finally {
      setBusy("");
    }
  }

  async function copy(draft: Draft) {
    try {
      await navigator.clipboard.writeText(`${draft.title}\n\n${draft.body}`);
      setCopied(draft.id);
      window.setTimeout(() => setCopied(""), 2000);
    } catch {
      /* clipboard blocked: the text is on screen to copy by hand */
    }
  }

  const pending = drafts.filter((d) => d.status === "pending");
  const decided = drafts.filter((d) => d.status !== "pending").slice(0, 6);

  return (
    <section className="mb-6 rounded-2xl border border-[#00ffcc]/25 bg-[#050507] p-5" aria-label="Content draft queue">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#00ffcc]">Content drafts · approval required</p>
          <h2 className="mt-1 text-lg font-semibold text-white">Nothing posts without your click.</h2>
          <p className="mt-1 max-w-2xl text-sm text-white/55">
            Short B2B posts for contractors. Approve & Publish marks one ready and copies it so you can paste it where you want it. Reject removes it
            from the queue. Auto-approve is off and cannot be turned on.
          </p>
        </div>
        <button
          type="button"
          disabled={!attached || busy !== "" || pending.length >= 5}
          onClick={() => void stage()}
          className="min-h-10 rounded-lg border border-[#FFE500] bg-[#FFE500]/10 px-4 font-mono text-[11px] uppercase tracking-[0.14em] text-[#FFE500] disabled:opacity-40"
        >
          {busy === "stage" ? "Staging…" : pending.length >= 5 ? "5 drafts waiting" : "Stage drafts"}
        </button>
      </div>

      {!attached ? <p className="mt-3 text-sm text-white/50">Attach the master session to review drafts.</p> : null}
      {error ? <p role="alert" className="mt-3 text-sm text-[#ff8a95]">{error}</p> : null}

      {attached && pending.length === 0 && !error ? <p className="mt-3 text-sm text-white/40">No drafts waiting. Press Stage drafts to queue 3–5.</p> : null}

      <ul className="mt-3 grid gap-3 lg:grid-cols-2">
        {pending.map((draft) => (
          <li key={draft.id} className="rounded-xl border border-white/12 bg-white/[0.02] p-4">
            <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-white/45">{CHANNEL_LABEL[draft.channel] ?? draft.channel} · pending</p>
            <p className="mt-1 font-semibold text-white">{draft.title}</p>
            <p className="mt-2 whitespace-pre-wrap text-sm text-white/70">{draft.body}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy !== ""}
                onClick={() => void decide(draft, "publish")}
                className="min-h-9 rounded-lg border border-[#39ff88] bg-[#39ff88]/10 px-3 font-mono text-[10px] uppercase tracking-[0.12em] text-[#39ff88] disabled:opacity-40"
              >
                Approve &amp; Publish
              </button>
              <button
                type="button"
                disabled={busy !== ""}
                onClick={() => void decide(draft, "reject")}
                className="min-h-9 rounded-lg border border-[#ff2a3d]/60 px-3 font-mono text-[10px] uppercase tracking-[0.12em] text-[#ff8a95] disabled:opacity-40"
              >
                Reject
              </button>
            </div>
          </li>
        ))}
      </ul>

      {decided.length ? (
        <ul className="mt-4 grid gap-1 text-xs text-white/50">
          {decided.map((draft) => (
            <li key={draft.id} className="flex flex-wrap items-center gap-2">
              <span className={draft.status === "published" ? "text-[#39ff88]" : "text-white/35"}>
                {draft.status === "published" ? "Published" : "Rejected"}
              </span>
              <span className="text-white/70">{draft.title}</span>
              {draft.status === "published" ? (
                <button type="button" onClick={() => void copy(draft)} className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#00ffcc]">
                  {copied === draft.id ? "Copied" : "Copy again"}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
