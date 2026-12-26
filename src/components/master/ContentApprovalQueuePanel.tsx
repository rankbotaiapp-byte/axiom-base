"use client";

import { useState } from "react";
import { Check, ExternalLink, X } from "lucide-react";
import type { ContentAction, ContentItem, ContentQueue, ContentState } from "@/lib/axiom/master-content-queue.server";
import { masterDeskError, masterDeskFetch } from "@/lib/axiom/master-desk-client";
import type { MasterFeed } from "./useMasterFeed";

const filters: Record<ContentState, string> = {
  pending_review: "Pending review",
  approved: "Approved",
  scheduled: "Scheduled",
  published: "Published",
  failed: "Failed",
};

const checks: Record<keyof ContentItem["checklist"], string> = {
  weatherOrDateRelevant: "Weather or date relevant",
  imageFromNichePool: "Image matches niche",
  validCtaLink: "Storefront link valid",
  accountConnected: "All channels connected",
};

type Props = {
  feed: MasterFeed<ContentQueue>;
  filter: ContentState;
  onFilter: (status: ContentState) => void;
  onChanged: () => void;
};

export function ContentApprovalQueuePanel({ feed, filter, onFilter, onChanged }: Props) {
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const items = feed.data?.items ?? [];
  const visible = items.filter((item) => item.status === filter);

  async function decide(item: ContentItem, action: ContentAction) {
    setBusy(item.postId);
    setNotice("");
    try {
      const res = await masterDeskFetch("/api/master/content-queue", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, postId: item.postId, shopId: item.shopId }),
      });
      if (!res.ok) {
        setNotice(await masterDeskError(res));
      } else {
        setNotice(`${item.slug || item.shopId}: ${action === "reject" ? "Rejected" : "Moved to Approved"}.`);
        onChanged();
      }
      await feed.refresh();
    } catch {
      setNotice("Could not confirm the update. Refresh before trying again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section data-copilot-target="content-approval-queue" aria-labelledby="content-approval-title"
      className="rounded-2xl border border-white/10 bg-[#050507]/90 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="content-approval-title" className="font-mono text-xs uppercase tracking-widest text-[#00f2fe]">
            Content approval queue
          </h2>
          <p className="mt-2 text-sm text-white/65">Latest 30 per status. Approve and Retry return posts to the normal publishing checks.</p>
        </div>
        <button type="button" disabled={feed.loading || !!busy} onClick={() => void feed.refresh()}
          className="min-h-11 rounded-xl border border-white/15 px-4 text-xs hover:border-[#00ffcc] disabled:opacity-60">
          {feed.loading ? "Checking…" : "Refresh queue"}
        </button>
      </div>
      <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Filter posts">
        {(Object.keys(filters) as ContentState[]).map((status) => (
          <button key={status} type="button" aria-pressed={filter === status}
            onClick={() => { onFilter(status); setNotice(""); }}
            className="min-h-11 rounded-lg border border-white/15 px-3 text-xs text-white/75 aria-pressed:border-[#00ffcc]/60 aria-pressed:bg-[#00ffcc]/10 aria-pressed:text-[#00ffcc]">
            {filters[status]} · {feed.data ? items.filter((row) => row.status === status).length : "—"}
          </button>
        ))}
      </div>
      <p className="mt-3 text-sm text-white/75" role="status">
        {feed.failed ? "Queue unavailable. Refresh to try again." : notice || (feed.data && !visible.length ? "No recent posts in this group." : "")}
      </p>
      {visible.map((item) => (
        <article key={item.postId} className="grid gap-4 border-t border-white/10 py-5 sm:grid-cols-[7rem_1fr] lg:grid-cols-[8rem_1fr_15rem]">
          {item.imageUrl ? (
            <img src={item.imageUrl} alt={item.tileId || `${item.niche} post`} loading="lazy"
              className="aspect-square w-28 rounded-xl bg-white/5 object-contain lg:w-32" />
          ) : <p className="text-xs text-white/60">No preview available</p>}
          <div className="min-w-0 space-y-2">
            <h3 className="text-sm font-semibold">{item.slug || item.shopId} · {item.niche}</h3>
            <span className="inline-block rounded-md bg-white/10 px-2 py-1 text-xs text-white/80">{item.weatherOrDateTrigger}</span>
            <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-white/80">{item.caption}</p>
            {item.ctaUrl && (
              <a href={item.ctaUrl} target="_blank" rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-sm text-[#00ffcc] hover:underline">
                /t/{item.slug} <ExternalLink size={14} aria-hidden />
              </a>
            )}
            {item.last_error && <p className="break-words text-sm text-[#ff8a95]">{item.last_error}</p>}
          </div>
          <div className="sm:col-start-2 lg:col-start-auto">
            <ul className="space-y-1.5 text-xs">
              {(Object.keys(checks) as Array<keyof typeof checks>).map((key) => {
                const pass = item.checklist[key];
                const Icon = pass ? Check : X;
                return (
                  <li key={key} className={`flex items-center gap-2 ${pass ? "text-emerald-200" : "text-[#ff8a95]"}`}>
                    <Icon size={15} aria-hidden /><span className="sr-only">{pass ? "Pass" : "Check failed"}</span>{checks[key]}
                  </li>
                );
              })}
            </ul>
            {(filter === "pending_review" || filter === "failed") && (
              <div className="mt-4 flex gap-2">
                <button type="button" disabled={!!busy} onClick={() => void decide(item, filter === "failed" ? "retry" : "approve")}
                  className="min-h-11 rounded-lg bg-[#00ffcc] px-4 text-sm font-semibold text-[#050507] disabled:opacity-50">
                  {busy === item.postId ? "Saving…" : filter === "failed" ? "Retry" : "Approve"}
                </button>
                {filter === "pending_review" && (
                  <button type="button" disabled={!!busy} onClick={() => void decide(item, "reject")}
                    className="min-h-11 rounded-lg border border-white/20 px-4 text-sm hover:text-[#ff8a95] disabled:opacity-50">
                    Reject
                  </button>
                )}
              </div>
            )}
          </div>
        </article>
      ))}
    </section>
  );
}
