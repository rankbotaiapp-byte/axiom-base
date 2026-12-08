"use client";

import { useCallback, useState, type ComponentProps } from "react";
import type { ConciergeSignal } from "./useConciergeSignals";

export type AxiomConciergeWidgetProps = {
  scope: string;
  surface: "landing" | "storefront";
  shopName?: string;
  slug?: string;
  niche?: string;
  bookHref?: string;
  signal: ConciergeSignal;
  leadId: string;
  onDismiss: () => void;
  onShown: () => void;
  onBook?: () => void;
  photoTriageEnabled?: boolean;
};

async function beacon(input: Record<string, unknown>): Promise<void> {
  try {
    await fetch("/api/concierge/engage", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
      keepalive: true,
    });
  } catch {
    /* ignore */
  }
}

function triggerLandingUnlock(): void {
  const frame = document.querySelector('iframe[title="AXIOM"]') as HTMLIFrameElement | null;
  const unlock = (frame?.contentWindow as { __axiomThumbUnlock?: () => void } | null)?.__axiomThumbUnlock;
  if (typeof unlock === "function") {
    unlock();
    return;
  }
  const doc = frame?.contentDocument;
  const targets = ["heroClaim", "stickyClaim", "cmpClaim"];
  for (const id of targets) {
    const el = doc?.getElementById(id);
    if (el instanceof HTMLElement) {
      el.click();
      return;
    }
  }
  const unlockBtn = frame?.contentDocument?.querySelector("[data-unlock]") as HTMLElement | null;
  unlockBtn?.click();
}

const SHELL_CLASS =
  "fixed z-[68] w-[min(100%,calc(100vw-2rem))] max-w-sm right-4 sm:right-6 bottom-[calc(5.25rem+env(safe-area-inset-bottom,0px))] md:bottom-8";

export function AxiomConciergeWidget(props: AxiomConciergeWidgetProps) {
  const [tab, setTab] = useState<"checkin" | "photo">("checkin");
  const [busy, setBusy] = useState(false);
  const [triageNote, setTriageNote] = useState<string | null>(null);
  const [bookUrl, setBookUrl] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const isLanding = props.surface === "landing";
  const label = props.shopName || "Axiom";

  const close = useCallback(() => {
    void beacon({
      leadId: props.leadId,
      event: "clicked",
      scope: props.scope,
      reason: "concierge_dismiss",
    });
    props.onShown();
    props.onDismiss();
    if (isLanding) setExpanded(false);
  }, [props, isLanding]);

  const open = props.signal.open;

  if (isLanding && !expanded) {
    return (
      <button
        type="button"
        className={`${SHELL_CLASS} rounded-full border border-[#00f2fe]/45 bg-[#050507]/92 px-4 py-2.5 font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-[#00f2fe] shadow-[0_0_28px_rgba(0,242,254,0.18)] backdrop-blur-md`}
        onClick={() => {
          setExpanded(true);
          void beacon({ leadId: props.leadId, event: "clicked", scope: props.scope, reason: "landing_launcher" });
        }}
      >
        Ask Axiom · $1 demo
      </button>
    );
  }

  if (!isLanding && !open) return null;

  const book =
    props.bookHref ||
    (props.slug ? `/${props.slug.replace(/^\/+/, "")}/book` : undefined);

  async function runPhotoTriage(file: File) {
    if (props.photoTriageEnabled === false) return;
    setBusy(true);
    setTriageNote(null);
    setBookUrl(null);
    try {
      const { compressImageFileToDataUrl } = await import("@/lib/axiom/client-image-compress");
      const dataUrl = await compressImageFileToDataUrl(file);
      const triagePath = props.slug && props.slug !== "landing" ? "/api/storefront/photo-triage" : "/api/concierge/photo-triage";
      const res = await fetch(triagePath, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          slug: props.slug || props.scope,
          niche: props.niche,
          imageDataUrl: dataUrl,
        }),
      });
      const body = (await res.json()) as {
        ok?: boolean;
        error?: string;
        triage?: { identification: string; safetySteps: string[]; shutoffWarnings: string[]; danger: boolean };
        bookUrl?: string;
        sessionKey?: string;
        storageHint?: { key: string; payload: Record<string, unknown> };
      };
      if (!res.ok || !body.ok || !body.triage) {
        setTriageNote(body.error || "Could not analyze that photo.");
        return;
      }
      if (body.storageHint) {
        window.sessionStorage.setItem(body.storageHint.key, JSON.stringify(body.storageHint.payload));
      } else if (body.sessionKey) {
        window.sessionStorage.setItem(
          body.sessionKey,
          JSON.stringify({ note: body.triage.identification }),
        );
      }
      const lines = [
        body.triage.identification,
        ...body.triage.safetySteps.map((s) => `• ${s}`),
        ...(body.triage.shutoffWarnings.length
          ? ["", "Safety:", ...body.triage.shutoffWarnings.map((s) => `• ${s}`)]
          : []),
      ];
      setTriageNote(lines.join("\n"));
      setBookUrl(body.bookUrl || book || null);
      void beacon({
        leadId: props.leadId,
        event: "help_sim_used",
        scope: props.scope,
        reason: "photo_triage",
      });
    } finally {
      setBusy(false);
    }
  }

  function handleBook() {
    if (isLanding) {
      void beacon({ leadId: props.leadId, event: "checkout_opened", scope: props.scope, reason: "landing_unlock" });
      triggerLandingUnlock();
      setExpanded(false);
      props.onShown();
      return;
    }
    void beacon({ leadId: props.leadId, event: "checkout_opened", scope: props.scope, reason: "concierge_book" });
    props.onShown();
    if (props.onBook) {
      props.onBook();
      return;
    }
    const target = bookUrl || book;
    if (target) window.location.href = target;
  }

  return (
    <HudDiv className={SHELL_CLASS}>
      <HudDiv
        className="w-full rounded-2xl border border-[#00f2fe]/35 bg-[#050507]/95 p-4 shadow-[0_0_40px_rgba(0,242,254,0.12)] backdrop-blur-md"
        role="dialog"
        aria-label="Axiom concierge check-in"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#00f2fe]">Concierge</p>
            <h2 className="mt-1 text-base font-semibold text-white">
              {isLanding ? "See how Axiom works for your trade?" : "Need a hand, or is something urgent?"}
            </h2>
            <p className="mt-1 text-xs text-white/55">
              {isLanding
                ? "Founder demo — preview a live storefront, Autopilot content, and the $1 unlock in under a minute."
                : "One quick check-in per visit — book, ask a question, or snap a problem photo."}
            </p>
          </div>
          <button
            type="button"
            onClick={close}
            className="shrink-0 rounded-lg border border-white/15 px-2 py-1 font-mono text-[10px] uppercase text-white/60"
          >
            Not now
          </button>
        </div>

        <div className={`mt-3 flex gap-2 ${isLanding || props.photoTriageEnabled === false ? "hidden" : ""}`}>
          <button
            type="button"
            onClick={() => setTab("checkin")}
            className={`flex-1 rounded-lg border px-2 py-2 font-mono text-[10px] uppercase tracking-[0.12em] ${
              tab === "checkin"
                ? "border-[#00ffcc]/60 text-[#00ffcc]"
                : "border-white/10 text-white/50"
            }`}
          >
            Quick help
          </button>
          {props.photoTriageEnabled !== false ? (
            <button
              type="button"
              onClick={() => setTab("photo")}
              className={`flex-1 rounded-lg border px-2 py-2 font-mono text-[10px] uppercase tracking-[0.12em] ${
                tab === "photo"
                  ? "border-[#00ffcc]/60 text-[#00ffcc]"
                  : "border-white/10 text-white/50"
              }`}
            >
              Photo triage
            </button>
          ) : null}
        </div>

        {tab === "photo" && props.photoTriageEnabled === false ? (
          <HudDiv className="mt-4 text-sm text-white/55">Photo triage is off on the master switchboard.</HudDiv>
        ) : tab === "checkin" || isLanding ? (
          <HudDiv className="mt-4 space-y-2 text-sm text-white/75">
            <p>
              {isLanding
                ? "Axiom is the 24/7 job engine — not another DIY site builder. Unlock for $1, see real bookings flow, then stay on $150/mo flat or $1,500 lifetime."
                : `${label} can answer common questions, hold a booking window, or route an emergency — no pressure.`}
            </p>
            <button
              type="button"
              onClick={handleBook}
              className="w-full rounded-full bg-[#00ffcc] px-4 py-2.5 text-sm font-semibold text-[#050507]"
            >
              {isLanding ? "$1 Unlock — 14-day storefront" : "Book the earliest visit"}
            </button>
            {!isLanding ? (
              <button
                type="button"
                onClick={() => {
                  props.onShown();
                  void beacon({ leadId: props.leadId, event: "help_sim_used", scope: props.scope, reason: "chat_hint" });
                  const help = document.querySelector("[data-axiom-help-fab]") as HTMLElement | null;
                  help?.click();
                }}
                className="w-full rounded-full border border-white/20 px-4 py-2 text-sm text-white/80"
              >
                Open HELP assistant
              </button>
            ) : null}
          </HudDiv>
        ) : (
          <div className="mt-4 space-y-3">
            <label className="block cursor-pointer rounded-xl border border-dashed border-[#00f2fe]/40 px-4 py-6 text-center text-sm text-white/70">
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="sr-only"
                disabled={busy}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void runPhotoTriage(file);
                }}
              />
              {busy ? "Analyzing…" : "Snap or upload a photo"}
            </label>
            {triageNote ? (
              <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded-lg border border-white/10 bg-black/40 p-3 text-xs text-white/80">
                {triageNote}
              </pre>
            ) : null}
            {bookUrl || book ? (
              <button
                type="button"
                disabled={busy}
                onClick={handleBook}
                className="w-full rounded-full bg-[#00ffcc] px-4 py-2.5 text-sm font-semibold text-[#050507] disabled:opacity-50"
              >
                Book earliest open slot (photo attached)
              </button>
            ) : null}
          </div>
        )}
      </HudDiv>
    </HudDiv>
  );
}

/** Plain div wrapper (avoid lowercase JSX tag — not an intrinsic element). */
function HudDiv(props: ComponentProps<"div">) {
  return <div {...props} />;
}