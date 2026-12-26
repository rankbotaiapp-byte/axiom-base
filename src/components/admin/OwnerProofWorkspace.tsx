"use client";

import { useCallback, useEffect, useState } from "react";
import { OwnerProofUploadCard } from "@/components/admin/OwnerProofUploadCard";

type QueuePost = {
  id: string;
  caption: string;
  status: string;
  stillUrl: string | null;
  createdAt: string;
};

export function OwnerProofWorkspace({
  slug,
  shopId,
  readonly,
}: {
  slug: string;
  shopId: string;
  readonly: boolean;
}) {
  const [posts, setPosts] = useState<QueuePost[]>([]);
  const [busy, setBusy] = useState("");

  const reload = useCallback(() => {
    void fetch(`/api/tenant/proof-queue?slug=${encodeURIComponent(slug)}`, {
      credentials: "same-origin",
      cache: "no-store",
    })
      .then(async (res) => (res.ok ? ((await res.json()) as { posts?: QueuePost[] }) : null))
      .then((json) => setPosts(json?.posts ?? []))
      .catch(() => setPosts([]));
  }, [slug]);

  useEffect(() => {
    reload();
  }, [reload]);

  async function act(postId: string, action: "approve" | "reject") {
    setBusy(postId + action);
    try {
      await fetch("/api/tenant/proof-queue", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ slug, postId, action }),
      });
      reload();
    } finally {
      setBusy("");
    }
  }

  return (
    <section className="grid max-w-full gap-4 overflow-x-hidden" data-owner-desk="proof">
      <OwnerProofUploadCard shopId={shopId} readonly={readonly} />
      <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
        <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#00f2fe]">Post queue</p>
        <p className="mt-2 text-sm text-white/60">Approve drafts for later publish. Live posting stays off until the shop is funded and armed.</p>
        {posts.length === 0 ? (
          <p className="mt-3 text-sm text-white/45">No posts waiting.</p>
        ) : (
          <ul className="mt-3 grid gap-3">
            {posts.map((post) => (
              <li key={post.id} className="rounded-xl border border-white/10 p-3">
                <p className="text-sm text-white/85">{post.caption || "Untitled proof"}</p>
                <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.12em] text-white/45">{post.status}</p>
                {post.status === "pending_approval" && !readonly ? (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={Boolean(busy)}
                      onClick={() => void act(post.id, "approve")}
                      className="min-h-9 rounded-full bg-[#00f2fe] px-3 text-sm font-semibold text-[#050507]"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(busy)}
                      onClick={() => void act(post.id, "reject")}
                      className="min-h-9 rounded-full border border-white/20 px-3 text-sm text-white/70"
                    >
                      Hold
                    </button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
