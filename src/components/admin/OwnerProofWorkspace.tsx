"use client";

import { useCallback, useEffect, useState } from "react";
import { OwnerProofUploadCard } from "@/components/admin/OwnerProofUploadCard";

type QueuePost = {
  id: string;
  caption: string;
  status: string;
  stillUrl: string | null;
  createdAt: string;
  channels: string[];
  channelReady: string[];
  channelBlocked: string[];
};

type ChannelGate = {
  allowed: string[];
  blocked: Array<{ target: string; reason: string }>;
};

const CHANNEL_LABEL: Record<string, string> = {
  facebook: "Facebook",
  instagram: "Instagram",
  gbp: "GBP",
  google_business: "GBP",
  web_storefront: "Web",
};

function labelChannel(channel: string): string {
  return CHANNEL_LABEL[channel] ?? channel;
}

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
  const [channels, setChannels] = useState<ChannelGate | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const reload = useCallback(() => {
    void fetch(`/api/tenant/proof-queue?slug=${encodeURIComponent(slug)}`, {
      credentials: "same-origin",
      cache: "no-store",
    })
      .then(async (res) =>
        res.ok
          ? ((await res.json()) as { posts?: QueuePost[]; channels?: ChannelGate })
          : null,
      )
      .then((json) => {
        setPosts(json?.posts ?? []);
        setChannels(json?.channels ?? null);
      })
      .catch(() => {
        setPosts([]);
        setChannels(null);
      });
  }, [slug]);

  useEffect(() => {
    reload();
  }, [reload]);

  async function act(postId: string, action: "approve" | "reject") {
    setBusy(postId + action);
    setError("");
    try {
      const res = await fetch("/api/tenant/proof-queue", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ slug, postId, action }),
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => null)) as { error?: string } | null;
        setError(json?.error || "Could not update that post.");
      }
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
        <p className="mt-2 text-sm text-white/60">
          Approve owner proof for Autopilot publish. Cron only ships posts you approve here — nothing auto-generated.
        </p>
        {channels ? (
          <ul className="mt-3 flex flex-wrap gap-2">
            {channels.allowed.map((target) => (
              <li
                key={target}
                className="rounded-full border border-[#00f2fe]/40 bg-[#00f2fe]/10 px-2 py-1 font-mono text-[10px] uppercase tracking-[0.12em] text-[#00f2fe]"
              >
                {labelChannel(target)} armed
              </li>
            ))}
            {channels.blocked.map((row) => (
              <li
                key={row.target}
                className="rounded-full border border-white/15 px-2 py-1 font-mono text-[10px] uppercase tracking-[0.12em] text-white/45"
                title={row.reason}
              >
                {labelChannel(row.target)} blocked
              </li>
            ))}
          </ul>
        ) : null}
        {error ? <p className="mt-3 text-sm text-[#ff2a3d]">{error}</p> : null}
        {posts.length === 0 ? (
          <p className="mt-3 text-sm text-white/45">No posts waiting.</p>
        ) : (
          <ul className="mt-3 grid gap-3">
            {posts.map((post) => (
              <li key={post.id} className="rounded-xl border border-white/10 p-3">
                <div className="flex flex-wrap gap-3">
                  {post.stillUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={post.stillUrl}
                      alt=""
                      className="h-20 w-20 shrink-0 rounded-lg border border-white/10 object-cover"
                    />
                  ) : null}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-white/85">{post.caption || "Untitled proof"}</p>
                    <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.12em] text-white/45">{post.status}</p>
                    <div className="mt-2 flex flex-wrap gap-1">
                      {post.channels.map((channel) => {
                        const ready = post.channelReady.includes(channel);
                        return (
                          <span
                            key={`${post.id}-${channel}`}
                            className={
                              ready
                                ? "rounded-full bg-[#00f2fe]/15 px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.1em] text-[#00f2fe]"
                                : "rounded-full border border-white/15 px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.1em] text-white/40"
                            }
                          >
                            {labelChannel(channel)}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                </div>
                {(post.status === "pending_approval" || post.status === "approved") && !readonly ? (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={Boolean(busy) || post.channelReady.length === 0}
                      onClick={() => void act(post.id, "approve")}
                      className="min-h-9 rounded-full bg-[#00f2fe] px-3 text-sm font-semibold text-[#050507] disabled:opacity-40"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(busy)}
                      onClick={() => void act(post.id, "reject")}
                      className="min-h-9 rounded-full border border-white/20 px-3 text-sm text-white/70"
                    >
                      Reject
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