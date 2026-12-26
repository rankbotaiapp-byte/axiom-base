"use client";

import { useRef, useState } from "react";

type DayPick = "today" | "tomorrow";

export function OwnerProofUploadCard({
  shopId,
  readonly,
}: {
  shopId: string;
  readonly: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [caption, setCaption] = useState("");
  const [day, setDay] = useState<DayPick>("today");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState("");
  const [queued, setQueued] = useState("");

  async function upload(file: File | undefined) {
    if (!file || readonly || busy) return;
    setBusy(true);
    setError("");
    setQueued("");
    const local = URL.createObjectURL(file);
    setPreview(local);
    try {
      const body = new FormData();
      body.set("shopId", shopId);
      body.set("image", file);
      body.set("slot", "gallery");
      body.set("purpose", "Job photo");
      body.set("caption", caption.trim());
      body.set("scheduledFor", day);
      const res = await fetch("/api/admin/media/upload", {
        method: "POST",
        credentials: "include",
        body,
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        asset?: { url?: string };
      };
      if (!res.ok || !json.asset?.url) {
        throw new Error(json.error || "That photo could not be saved");
      }
      setPreview(json.asset.url);
      setQueued(day === "tomorrow" ? "Queued for tomorrow's post" : "Queued for today's post");
      setCaption("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setBusy(false);
      URL.revokeObjectURL(local);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <section
      className="rounded-2xl border border-[#00f2fe]/35 bg-[#050507] p-4 shadow-[0_0_40px_rgba(0,242,254,0.08)] sm:p-5"
      aria-labelledby="owner-proof-upload-heading"
    >
      <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#00f2fe]">Daily proof</p>
      <h2 id="owner-proof-upload-heading" className="mt-1 text-xl font-semibold text-[#f4f7fb]">
        + Upload Today&apos;s Job Photo
      </h2>
      <p className="mt-2 text-sm text-white/65">
        Drop a finished job photo — Axiom turns it into today&apos;s or tomorrow&apos;s post automatically.
      </p>

      <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Post day">
        {(["today", "tomorrow"] as const).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={day === value}
            disabled={readonly || busy}
            onClick={() => setDay(value)}
            className={`min-h-11 rounded-full border px-4 font-mono text-[11px] uppercase tracking-[0.14em] ${
              day === value
                ? "border-[#00ffcc] bg-[#00ffcc]/15 text-[#00ffcc]"
                : "border-white/15 text-white/60 hover:border-[#00f2fe]/40"
            }`}
          >
            {value}
          </button>
        ))}
      </div>

      <label className="mt-4 grid gap-1.5">
        <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-white/45">Job note (optional)</span>
        <input
          value={caption}
          maxLength={80}
          disabled={readonly || busy}
          onChange={(event) => setCaption(event.target.value)}
          placeholder="Water heater swap, Medford"
          className="min-h-11 rounded-xl border border-white/15 bg-black/40 px-3 text-sm text-white outline-none focus:border-[#00f2fe]/50"
        />
      </label>

      <input
        ref={inputRef}
        type="file"
        accept="image/*,.heic,.heif,image/heic,image/heif"
        capture="environment"
        className="sr-only"
        disabled={readonly || busy}
        onChange={(event) => void upload(event.target.files?.[0])}
      />

      <button
        type="button"
        disabled={readonly || busy}
        onClick={() => inputRef.current?.click()}
        className="mt-4 inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-[#00ffcc] px-4 text-sm font-semibold text-[#050507] disabled:opacity-50 sm:w-auto"
      >
        {busy ? "Saving photo…" : "+ Upload Today's Job Photo"}
      </button>

      {preview ? (
        <div className="mt-4 flex items-start gap-3">
          <img src={preview} alt="Uploaded job proof" className="h-24 w-24 rounded-xl object-cover" />
          <div>
            {queued ? <p className="text-sm text-[#00ffcc]">{queued}</p> : null}
            {error ? <p className="text-sm text-[#ff8a95]">{error}</p> : null}
          </div>
        </div>
      ) : error ? (
        <p className="mt-3 text-sm text-[#ff8a95]">{error}</p>
      ) : null}
    </section>
  );
}
